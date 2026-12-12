"""Map method VAs to names from ILSpy output of Cpp2IL dummy dlls (cs/*.cs) -> addrmap.json. Run in the work dir."""
import re,sys,os,json
out={}
tdecl=re.compile(r'^(\t*)(?:[\w\[\]]+\s)*?(?:class|struct|interface|enum)\s+([^\s:{(]+)')
addr=re.compile(r'\[Address\(RVA = "0x([0-9A-F]+)"')
for f in sorted(os.listdir('cs')):
    asm=f[:-3]; stack=[]; ns=''; pending=None
    for line in open('cs/'+f,encoding='utf-8',errors='replace'):
        if line.startswith('namespace '): ns=line.split()[1].rstrip(';')+'.'; stack=[]; continue
        mc=re.match(r'^(\t*)\}\s*$',line)
        if mc: stack=[x for x in stack if x[0]<len(mc.group(1))]; continue
        m=tdecl.match(line)
        if m and '(' not in line:
            d=len(m.group(1)); stack=[s for s in stack if s[0]<d]; stack.append((d,m.group(2))); continue
        m=addr.search(line)
        if m: pending=int(m.group(1),16); continue
        if pending is not None:
            s=line.strip()
            if s.startswith('['): continue
            mm=re.search(r'([\w\.<>`,\[\] ]+?)\s*\(',s)
            name=s.split('(')[0].split()[-1] if '(' in s else s
            cls='+'.join(x[1] for x in stack)
            out[pending]=f"{ns}{cls}::{name}"
            pending=None
json.dump({hex(0x180000000+k):v for k,v in out.items()},open('addrmap.json','w'))
print(len(out))
