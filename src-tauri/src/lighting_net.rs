//! Lighting over the network: Art-Net (ArtDmx, Art-Net 4) and sACN
//! (ANSI E1.31), for lights and DMX nodes on the church network rather than
//! on a USB box. The lighting output thread (lighting.rs) hands each frame
//! to `NetSender::send`; packets go out when the frame changes and once a
//! second otherwise, which every receiver accepts as a live stream and keeps
//! traffic light on a Wi-Fi booth network.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::net::{Ipv4Addr, SocketAddr, SocketAddrV4, ToSocketAddrs, UdpSocket};
use std::time::{Duration, Instant};

pub const UNIVERSE: usize = 512;
pub const ARTNET_PORT: u16 = 6454;
pub const SACN_PORT: u16 = 5568;
const KEEPALIVE: Duration = Duration::from_millis(1000);

/// One network output, as Setup saves it.
#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct NetOutput {
    pub id: String,
    /// "artnet" or "sacn".
    pub kind: String,
    /// Art-Net: the 15-bit port-address (0 is the first universe).
    /// sACN: 1 to 63999.
    pub universe: u16,
    /// A node's address, or empty for everyone: Art-Net broadcast, sACN
    /// multicast.
    #[serde(default)]
    pub target: String,
    #[serde(default = "yes")]
    pub on: bool,
    /// Which of ProDeck's universes this output carries (1 is the first).
    #[serde(default = "first")]
    pub source: u16,
}

fn first() -> u16 {
    1
}

fn yes() -> bool {
    true
}

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NetState {
    pub id: String,
    pub ok: bool,
    pub error: Option<String>,
    pub packets: u64,
    /// Where it's going, in words for Setup.
    pub to: String,
}

/// An Art-Net ArtDmx packet (OpDmx 0x5000, protocol 14).
pub fn artnet_packet(frame: &[u8; UNIVERSE], port_address: u16, sequence: u8) -> Vec<u8> {
    let mut p = Vec::with_capacity(18 + UNIVERSE);
    p.extend_from_slice(b"Art-Net\0");
    p.extend_from_slice(&0x5000u16.to_le_bytes());
    p.extend_from_slice(&14u16.to_be_bytes());
    p.push(sequence);
    p.push(0); // physical port
    p.push((port_address & 0xFF) as u8); // SubUni
    p.push(((port_address >> 8) & 0x7F) as u8); // Net
    p.extend_from_slice(&(UNIVERSE as u16).to_be_bytes());
    p.extend_from_slice(frame);
    p
}

/// An E1.31 data packet: root, framing and DMP layers, 638 bytes.
pub fn sacn_packet(frame: &[u8; UNIVERSE], universe: u16, sequence: u8, cid: &[u8; 16], source: &str, terminated: bool) -> Vec<u8> {
    let mut p = Vec::with_capacity(638);
    let flen = |len: usize| (0x7000u16 | len as u16).to_be_bytes();
    // Root layer
    p.extend_from_slice(&0x0010u16.to_be_bytes());
    p.extend_from_slice(&0x0000u16.to_be_bytes());
    p.extend_from_slice(b"ASC-E1.17\0\0\0");
    p.extend_from_slice(&flen(638 - 16));
    p.extend_from_slice(&0x0000_0004u32.to_be_bytes());
    p.extend_from_slice(cid);
    // Framing layer
    p.extend_from_slice(&flen(638 - 38));
    p.extend_from_slice(&0x0000_0002u32.to_be_bytes());
    let mut name = [0u8; 64];
    for (i, b) in source.bytes().take(63).enumerate() {
        name[i] = b;
    }
    p.extend_from_slice(&name);
    p.push(100); // priority
    p.extend_from_slice(&0u16.to_be_bytes()); // sync address
    p.push(sequence);
    p.push(if terminated { 0x40 } else { 0 });
    p.extend_from_slice(&universe.to_be_bytes());
    // DMP layer
    p.extend_from_slice(&flen(638 - 115));
    p.push(0x02);
    p.push(0xA1);
    p.extend_from_slice(&0u16.to_be_bytes());
    p.extend_from_slice(&1u16.to_be_bytes());
    p.extend_from_slice(&(UNIVERSE as u16 + 1).to_be_bytes());
    p.push(0); // start code
    p.extend_from_slice(frame);
    p
}

/// The multicast group for an sACN universe.
pub fn sacn_multicast(universe: u16) -> Ipv4Addr {
    Ipv4Addr::new(239, 255, (universe >> 8) as u8, (universe & 0xFF) as u8)
}

/// Where an output's packets go.
pub fn destination(o: &NetOutput) -> Result<SocketAddr, String> {
    let (default_ip, port) = match o.kind.as_str() {
        "artnet" => (Ipv4Addr::BROADCAST, ARTNET_PORT),
        "sacn" => (sacn_multicast(o.universe), SACN_PORT),
        k => return Err(format!("Unknown kind of output: {k}")),
    };
    let t = o.target.trim();
    if t.is_empty() {
        return Ok(SocketAddr::V4(SocketAddrV4::new(default_ip, port)));
    }
    if let Ok(ip) = t.parse::<Ipv4Addr>() {
        return Ok(SocketAddr::V4(SocketAddrV4::new(ip, port)));
    }
    // A name like node.local: resolve it (cached by the caller).
    (t, port)
        .to_socket_addrs()
        .map_err(|_| format!("Couldn't find {t} on the network"))?
        .find(|a| a.is_ipv4())
        .ok_or_else(|| format!("Couldn't find {t} on the network"))
}

pub fn valid(o: &NetOutput) -> Result<(), String> {
    match o.kind.as_str() {
        "artnet" if o.universe <= 0x7FFF => Ok(()),
        "sacn" if (1..=63999).contains(&o.universe) => Ok(()),
        "artnet" => Err("Art-Net universes go up to 32767.".into()),
        "sacn" => Err("sACN universes go from 1 to 63999.".into()),
        k => Err(format!("Unknown kind of output: {k}")),
    }
}

/// Sends frames to every network output, keeping each one's sequence and
/// what it last sent.
pub struct NetSender {
    sock: Option<UdpSocket>,
    cid: [u8; 16],
    seq: HashMap<String, u8>,
    last: HashMap<String, (Instant, [u8; UNIVERSE])>,
    addrs: HashMap<String, (String, Result<SocketAddr, String>, Instant)>,
    pub states: Vec<NetState>,
}

impl NetSender {
    pub fn new() -> Self {
        // A source id that stays the same while ProDeck runs.
        let mut cid = [0u8; 16];
        let seed = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0) ^ (std::process::id() as u128) << 64;
        cid.copy_from_slice(&seed.to_le_bytes());
        NetSender { sock: None, cid, seq: HashMap::new(), last: HashMap::new(), addrs: HashMap::new(), states: vec![] }
    }

    fn socket(&mut self) -> Result<&UdpSocket, String> {
        if self.sock.is_none() {
            let s = UdpSocket::bind("0.0.0.0:0").map_err(|e| format!("Couldn't open the network: {e}"))?;
            let _ = s.set_broadcast(true);
            let _ = s.set_multicast_ttl_v4(4);
            let _ = s.set_nonblocking(true);
            self.sock = Some(s);
        }
        Ok(self.sock.as_ref().unwrap())
    }

    fn addr(&mut self, o: &NetOutput) -> Result<SocketAddr, String> {
        // Names are looked up again every 30 seconds; addresses parse instantly.
        let key = format!("{}|{}|{}", o.kind, o.universe, o.target);
        if let Some((k, a, at)) = self.addrs.get(&o.id) {
            if *k == key && at.elapsed() < Duration::from_secs(30) {
                return a.clone();
            }
        }
        let a = destination(o);
        self.addrs.insert(o.id.clone(), (key, a.clone(), Instant::now()));
        a
    }

    /// Send `frame` to each output that's on, when it changed or the
    /// keep-alive is due (or always, with `force`). `terminated` tells sACN
    /// receivers this source is stopping.
    pub fn send(&mut self, outputs: &[NetOutput], all: &[u8], force: bool, terminated: bool) {
        let mut states = Vec::with_capacity(outputs.len());
        for o in outputs {
            let prev = self.states.iter().find(|s| s.id == o.id).cloned().unwrap_or_default();
            let mut st = NetState { id: o.id.clone(), packets: prev.packets, ..Default::default() };
            if !o.on {
                st.to = "Off".into();
                states.push(st);
                continue;
            }
            if let Err(e) = valid(o) {
                st.error = Some(e);
                states.push(st);
                continue;
            }
            // This output's universe out of everything the engine mixes.
            let mut frame = [0u8; UNIVERSE];
            let from = (o.source.max(1) as usize - 1) * UNIVERSE;
            if from < all.len() {
                let n = UNIVERSE.min(all.len() - from);
                frame[..n].copy_from_slice(&all[from..from + n]);
            }
            let frame = &frame;
            let due = force
                || match self.last.get(&o.id) {
                    Some((at, f)) => f != frame || at.elapsed() >= KEEPALIVE,
                    None => true,
                };
            let addr = self.addr(o);
            st.to = match &addr {
                Ok(a) => a.to_string(),
                Err(_) => o.target.clone(),
            };
            if !due {
                st.ok = prev.ok;
                st.error = prev.error;
                states.push(st);
                continue;
            }
            let seq = self.seq.entry(o.id.clone()).or_insert(0);
            // Art-Net sequence 0 means "not used"; skip it.
            *seq = seq.wrapping_add(1);
            if *seq == 0 && o.kind == "artnet" {
                *seq = 1;
            }
            let packet = if o.kind == "artnet" { artnet_packet(frame, o.universe, *seq) } else { sacn_packet(frame, o.universe, *seq, &self.cid, "ProDeck", terminated) };
            let res = addr.and_then(|a| self.socket().and_then(|s| s.send_to(&packet, a).map_err(|e| format!("Couldn't send: {e}"))));
            match res {
                Ok(_) => {
                    st.ok = true;
                    st.packets += 1;
                    self.last.insert(o.id.clone(), (Instant::now(), *frame));
                }
                Err(e) => st.error = Some(e),
            }
            states.push(st);
        }
        self.states = states;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn artnet_dmx_header_is_by_the_book() {
        let mut f = [0u8; UNIVERSE];
        f[0] = 255;
        f[511] = 7;
        let p = artnet_packet(&f, 0x0123, 9);
        assert_eq!(&p[0..8], b"Art-Net\0");
        assert_eq!(&p[8..10], &[0x00, 0x50], "OpDmx, low byte first");
        assert_eq!(&p[10..12], &[0, 14], "protocol 14");
        assert_eq!(p[12], 9);
        assert_eq!((p[14], p[15]), (0x23, 0x01), "SubUni then Net");
        assert_eq!(&p[16..18], &[0x02, 0x00], "512 channels");
        assert_eq!((p[18], p[18 + 511], p.len()), (255, 7, 530));
    }

    #[test]
    fn sacn_data_packet_is_638_bytes_with_the_right_layers() {
        let mut f = [0u8; UNIVERSE];
        f[0] = 200;
        let p = sacn_packet(&f, 1, 5, &[1; 16], "ProDeck", false);
        assert_eq!(p.len(), 638);
        assert_eq!(&p[4..16], b"ASC-E1.17\0\0\0");
        assert_eq!(u16::from_be_bytes([p[16], p[17]]), 0x7000 | 622, "root flags and length");
        assert_eq!(u32::from_be_bytes([p[18], p[19], p[20], p[21]]), 4);
        assert_eq!(u16::from_be_bytes([p[38], p[39]]), 0x7000 | 600, "framing flags and length");
        assert_eq!(&p[44..51], b"ProDeck");
        assert_eq!(p[108], 100, "priority");
        assert_eq!((p[111], p[112]), (5, 0), "sequence, options");
        assert_eq!(u16::from_be_bytes([p[113], p[114]]), 1, "universe");
        assert_eq!(u16::from_be_bytes([p[115], p[116]]), 0x7000 | 523, "DMP flags and length");
        assert_eq!((p[117], p[118]), (0x02, 0xA1));
        assert_eq!(u16::from_be_bytes([p[123], p[124]]), 513);
        assert_eq!((p[125], p[126]), (0, 200), "start code then channel 1");
        assert_eq!(sacn_packet(&f, 1, 5, &[1; 16], "ProDeck", true)[112], 0x40, "stream terminated");
    }

    #[test]
    fn destinations_default_to_broadcast_or_multicast() {
        let a = NetOutput { id: "a".into(), kind: "artnet".into(), universe: 0, target: String::new(), on: true, source: 1 };
        assert_eq!(destination(&a).unwrap().to_string(), "255.255.255.255:6454");
        let s = NetOutput { id: "s".into(), kind: "sacn".into(), universe: 258, target: String::new(), on: true, source: 1 };
        assert_eq!(destination(&s).unwrap().to_string(), "239.255.1.2:5568");
        let n = NetOutput { target: "10.0.0.5".into(), ..a.clone() };
        assert_eq!(destination(&n).unwrap().to_string(), "10.0.0.5:6454");
        assert!(valid(&NetOutput { universe: 0, ..s.clone() }).is_err(), "sACN universe 0 isn't allowed");
    }

    #[test]
    fn sends_on_change_and_keeps_quiet_otherwise() {
        let mut n = NetSender::new();
        // Loopback, so the test never touches the real network.
        let rx = UdpSocket::bind("127.0.0.1:0").unwrap();
        rx.set_read_timeout(Some(Duration::from_millis(200))).unwrap();
        let port = rx.local_addr().unwrap().port();
        let o = NetOutput { id: "a".into(), kind: "artnet".into(), universe: 0, target: "127.0.0.1".into(), on: true, source: 1 };
        // Point the cached address at the test socket's port.
        n.addrs.insert("a".into(), (format!("{}|{}|{}", o.kind, o.universe, o.target), Ok(format!("127.0.0.1:{port}").parse().unwrap()), Instant::now()));
        let f = [1u8; UNIVERSE];
        n.send(&[o.clone()], &f[..], false, false);
        n.send(&[o.clone()], &f[..], false, false);
        assert_eq!(n.states[0].packets, 1, "an unchanged frame waits for the keep-alive");
        let mut buf = [0u8; 600];
        assert_eq!(rx.recv(&mut buf).unwrap(), 530);
        let g = [2u8; UNIVERSE];
        n.send(&[o.clone()], &g[..], false, false);

        assert_eq!(n.states[0].packets, 2);
        assert!(n.states[0].ok);
        // Universe 2 of a two-universe frame goes to an output sourcing 2.
        let mut two = vec![0u8; UNIVERSE * 2];
        two[UNIVERSE] = 77;
        let o2 = NetOutput { id: "b".into(), source: 2, ..o.clone() };
        n.addrs.insert("b".into(), (format!("{}|{}|{}", o2.kind, o2.universe, o2.target), Ok(format!("127.0.0.1:{port}").parse().unwrap()), Instant::now()));
        let _ = rx.recv(&mut buf);
        n.send(&[o2], &two, true, false);
        let got = rx.recv(&mut buf).unwrap();
        assert_eq!((got, buf[18]), (530, 77), "channel 1 of universe 2");
    }
}
