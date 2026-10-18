# -*- coding: utf-8 -*-
import sys, io, hashlib, datetime, struct
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
import pefile

import os
# 样本目录：默认取环境变量 RB_SAMPLE，找不到就退回脚本同级的 sample/ 目录
SAMPLE = os.environ.get("RB_SAMPLE") or os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "sample")

p = os.path.join(SAMPLE, "ReadBook.exe")
d = open(p, 'rb').read()
print("size", len(d), "sha256", hashlib.sha256(d).hexdigest())
pe = pefile.PE(p, fast_load=True)
pe.parse_data_directories()
print("Machine", hex(pe.FILE_HEADER.Machine))
print("TimeDateStamp", pe.FILE_HEADER.TimeDateStamp, datetime.datetime.utcfromtimestamp(pe.FILE_HEADER.TimeDateStamp))
print("Subsystem", pe.OPTIONAL_HEADER.Subsystem, "LinkerVer", pe.OPTIONAL_HEADER.MajorLinkerVersion, pe.OPTIONAL_HEADER.MinorLinkerVersion)
print("ImageBase", hex(pe.OPTIONAL_HEADER.ImageBase), "EntryPoint", hex(pe.OPTIONAL_HEADER.AddressOfEntryPoint))
print("Sections:")
for s in pe.sections:
    print("  %-10s va=%08x vs=%08x raw=%08x rs=%08x char=%08x" % (
        s.Name.rstrip(b"\0").decode('latin1'), s.VirtualAddress, s.Misc_VirtualSize,
        s.PointerToRawData, s.SizeOfRawData, s.Characteristics))
print("Imports:")
if hasattr(pe, 'DIRECTORY_ENTRY_IMPORT'):
    for e in pe.DIRECTORY_ENTRY_IMPORT:
        names = [i.name.decode('latin1') if i.name else "ord%d" % i.ordinal for i in e.imports]
        print("  %s (%d): %s" % (e.dll.decode('latin1'), len(names), " ".join(names)))
print("Exports:", getattr(getattr(pe, 'DIRECTORY_ENTRY_EXPORT', None), 'name', None))
if hasattr(pe, 'DIRECTORY_ENTRY_RESOURCE'):
    print("Resources:")
    for t in pe.DIRECTORY_ENTRY_RESOURCE.entries:
        nm = pefile.RESOURCE_TYPE.get(t.struct.Id, t.struct.Id)
        print("  type", nm, "count", len(t.directory.entries))
        for e in t.directory.entries:
            n = pe.get_string_at_rva(e.name.string) if e.name else str(e.id)
            for l in e.directory.entries:
                print("      id=%-12s lang=%s size=%d off=0x%x" % (n, l.data.lang, l.data.struct.Size, l.data.struct.OffsetToData))
