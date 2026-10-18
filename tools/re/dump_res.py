# -*- coding: utf-8 -*-
import sys, io, os, re, struct
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
import pefile

OUT = os.path.join(os.environ["PI_SCRATCH_DIR"], "out", "res")
os.makedirs(OUT, exist_ok=True)

def dump_res(path, tag):
    pe = pefile.PE(path)
    counts = {}
    for t in pe.DIRECTORY_ENTRY_RESOURCE.entries:
        tname = pefile.RESOURCE_TYPE.get(t.struct.Id, "T%d" % t.struct.Id)
        for e in t.directory.entries:
            n = e.name.string.decode('utf-16le', 'replace') if e.name else str(e.id)
            if isinstance(n, bytes): n = n.decode('latin1')
            for lang in e.directory.entries:
                ds = lang.data.struct
                data = pe.get_data(ds.OffsetToData, ds.Size)
                fn = "%s_%s_%s_%s.bin" % (tag, tname.replace(' ', ''), str(n).replace('\\','_'), lang.data.lang)
                open(os.path.join(OUT, fn), 'wb').write(data)
                counts[(tname, str(n))] = ds.Size
    print("==", path)
    for k, v in sorted(counts.items()):
        print("   %-14s %-16s %d bytes" % (k[0], k[1], v))

dump_res(r"F:\readbook\ReadBook.exe", "main")
for m in ["PlayMidi.4rb", "ReadTime.4RB", "SetupWizard.4rb", "PRINT.4RB", "DirectX.4RB"]:
    try:
        dump_res(os.path.join(r"F:\readbook", m), m.split('.')[0])
    except Exception as ex:
        print(m, "ERR", ex)
print("\nfiles:", len(os.listdir(OUT)))
