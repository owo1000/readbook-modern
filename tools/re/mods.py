# -*- coding: utf-8 -*-
import sys, io, os, datetime
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
import pefile

# 样本目录：默认取环境变量 RB_SAMPLE，找不到就退回脚本同级的 sample/ 目录
SAMPLE = os.environ.get("RB_SAMPLE") or os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "sample")
# 输出根目录（默认 ./out）
OUT_DIR = os.environ.get("RB_OUT") or os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "out")


for f in ["DirectX.4RB","PRINT.4RB","PlayMidi.4rb","ReadTime.4RB","SetupWizard.4rb","RBBackup.DAT"]:
    p = os.path.join(SAMPLE, f)
    d = open(p, 'rb').read()
    off = 0
    if f.endswith(".DAT"):
        off = d.find(b'MZ')
        print("#"*70); print(f, "embedded PE at +0x%x, prefix=%s" % (off, d[:off].hex(' ')))
        d = d[off:]
        p2 = os.path.join(OUT_DIR, "out", "rbbackup_inner.exe")
        open(p2, 'wb').write(d)
        p = p2
    print("#"*70)
    print(f, len(d))
    try:
        pe = pefile.PE(p)
    except Exception as e:
        print("  PE parse failed:", e); continue
    print("  machine=%x ts=%s subsystem=%d linker=%d.%d base=%x ep=%x" % (
        pe.FILE_HEADER.Machine,
        datetime.datetime.utcfromtimestamp(pe.FILE_HEADER.TimeDateStamp).isoformat(),
        pe.OPTIONAL_HEADER.Subsystem, pe.OPTIONAL_HEADER.MajorLinkerVersion,
        pe.OPTIONAL_HEADER.MinorLinkerVersion, pe.OPTIONAL_HEADER.ImageBase,
        pe.OPTIONAL_HEADER.AddressOfEntryPoint))
    print("  Characteristics=%08x  DllCharacteristics=%04x  Magic=%04x" % (
        pe.FILE_HEADER.Characteristics, pe.OPTIONAL_HEADER.DllCharacteristics, pe.OPTIONAL_HEADER.Magic))
    for s in pe.sections:
        print("   sec %-10s va=%08x vs=%08x raw=%08x rs=%08x ch=%08x" % (
            s.Name.rstrip(b"\0").decode('latin1'), s.VirtualAddress, s.Misc_VirtualSize,
            s.PointerToRawData, s.SizeOfRawData, s.Characteristics))
    if hasattr(pe, 'DIRECTORY_ENTRY_IMPORT'):
        print("  imports:")
        for e in pe.DIRECTORY_ENTRY_IMPORT:
            names = [i.name.decode('latin1') if i.name else "ord%d" % i.ordinal for i in e.imports]
            print("    %s (%d): %s" % (e.dll.decode('latin1'), len(names), " ".join(names[:80])))
    else:
        print("  imports: NONE")
    if hasattr(pe, 'DIRECTORY_ENTRY_EXPORT') and pe.DIRECTORY_ENTRY_EXPORT:
        print("  exports (%s):" % pe.DIRECTORY_ENTRY_EXPORT.name)
        for s in pe.DIRECTORY_ENTRY_EXPORT.symbols:
            print("    ord=%d rva=%x name=%s" % (s.ordinal, s.address, s.name.decode('latin1') if s.name else None))
    if hasattr(pe, 'DIRECTORY_ENTRY_RESOURCE'):
        print("  resource types:", [pefile.RESOURCE_TYPE.get(t.struct.Id, t.struct.Id) for t in pe.DIRECTORY_ENTRY_RESOURCE.entries])
