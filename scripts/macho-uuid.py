#!/usr/bin/env python3
"""Give ProDeck's executable the same Mach-O UUID on every build.

macOS Local Network permission (Settings > Privacy & Security > Local Network)
is enforced by executable UUID, not by bundle id or signature: nehelper maps
the allowed entry to the UUID it saw when the switch was turned on and keeps
that mapping cached. The linker makes a fresh UUID for every build, so after an
install or update the new binary matches no allowed entry, falls to the
default deny, and macOS never asks again. ProPresenter, the ATEM, the console
and Bonjour all go dark with no prompt, and turning the switch off and on
didn't bring it back on the booth Mac (2026-12-03).

Pinning the UUID per architecture means the entry the user allowed once keeps
covering every later build. Run before codesign: it edits the header, so the
signature has to be made afterwards.

  macho-uuid.py <binary>          print each slice's UUID
  macho-uuid.py <binary> --pin    set each slice to the fixed UUID below
"""
import struct
import sys
import uuid

# arm64's value is the build that was allowed on the booth Mac on 2026-12-03,
# so that Mac keeps working without touching the switch. Never change these:
# a new value is a new app to macOS on every Mac that has ProDeck.
PINNED = {
    0x0100000C: uuid.UUID("9176801D-2529-32C3-AD71-2F7D76DA752A"),  # arm64
    0x01000007: uuid.UUID("A728CAC7-3069-55AE-980A-0061413BB7C1"),  # x86_64
}
ARCH = {0x0100000C: "arm64", 0x01000007: "x86_64"}
LC_UUID = 0x1B


def slice_offsets(b):
    magic = struct.unpack(">I", b[:4])[0]
    if magic == 0xCAFEBABE:
        n = struct.unpack(">I", b[4:8])[0]
        return [struct.unpack(">iiIII", b[8 + i * 20 : 28 + i * 20])[2] for i in range(n)]
    if magic == 0xCAFEBABF:
        n = struct.unpack(">I", b[4:8])[0]
        return [struct.unpack(">iiQQII", b[8 + i * 32 : 40 + i * 32])[2] for i in range(n)]
    return [0]


def uuid_field(b, off):
    magic, cpu = struct.unpack("<Ii", b[off : off + 8])
    if magic not in (0xFEEDFACF, 0xFEEDFACE):
        sys.exit(f"not a Mach-O slice at {off}")
    ncmds = struct.unpack("<I", b[off + 16 : off + 20])[0]
    p = off + (32 if magic == 0xFEEDFACF else 28)
    for _ in range(ncmds):
        cmd, size = struct.unpack("<II", b[p : p + 8])
        if cmd == LC_UUID:
            return cpu, p + 8
        p += size
    sys.exit(f"{ARCH.get(cpu, cpu)} slice has no LC_UUID")


def main():
    if len(sys.argv) not in (2, 3) or (len(sys.argv) == 3 and sys.argv[2] != "--pin"):
        sys.exit(__doc__)
    path, pin = sys.argv[1], len(sys.argv) == 3
    b = bytearray(open(path, "rb").read())
    for off in slice_offsets(b):
        cpu, at = uuid_field(b, off)
        name = ARCH.get(cpu, hex(cpu))
        old = uuid.UUID(bytes=bytes(b[at : at + 16]))
        if not pin:
            print(f"{name} {str(old).upper()}")
            continue
        if cpu not in PINNED:
            sys.exit(f"no pinned UUID for {name}")
        b[at : at + 16] = PINNED[cpu].bytes
        print(f"  ✓ {name} UUID pinned to {str(PINNED[cpu]).upper()}")
    if pin:
        open(path, "wb").write(b)


main()
