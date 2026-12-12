"""Annotate a Cpp2IL ISIL dump: name calls, string literals, classes, generic methods and static fields.

Run from a work dir holding cs/ (ILSpy output of Cpp2IL dummy dlls), addrmap.json (addrmap.py) and isil/.
Usage: sym.py <isil type file> <method-name regex>
"""
import os
import struct,json,re,sys,functools
from pe import *
p=PE(); b=open(MD,'rb').read()
H=struct.unpack_from('<100I',b,0)
sec=lambda k:(H[2+3*k],H[3+3*k],H[4+3*k])
S=sec(2)[0]; TD=sec(19)[0]; ME=sec(5)[0]; FI=sec(11)[0]; FR=sec(18)[0]
@functools.lru_cache(None)
def s(i):
    e=b.index(b'\0',S+i); return b[S+i:e].decode()
def td(k): return struct.unpack_from('<IIIIIhIIIII',b,TD+82*k)
@functools.lru_cache(None)
def tdname(k):
    f=td(k); n=s(f[0])
    if f[3]!=0xFFFFFFFF:
        d=typename(f[3]); return d+'+'+n
    return (s(f[1])+'.' if s(f[1]) else '')+n
MR=int(os.environ.get('METAREG','0x183D1C380'),16)  # from the Cpp2IL log: 'Got Binary codereg: ..., metareg: ...'
mr=[p.q(MR+8*i) for i in range(14)]
TYPES=mr[7]; SPECS=mr[9]; GMT=mr[5]; GMTN=mr[4]
PRIM={1:'void',2:'bool',3:'char',4:'sbyte',5:'byte',6:'short',7:'ushort',8:'int',9:'uint',0xa:'long',0xb:'ulong',0xc:'float',0xd:'double',0xe:'string',0x18:'IntPtr',0x19:'UIntPtr',0x1c:'object'}
def rdq(va): return p.q(va)
@functools.lru_cache(None)
def typeptr_name(tp):
    data=rdq(tp); bits=rdq(tp+8)&0xffffffff; t=(bits>>16)&0xff
    if t in PRIM: return PRIM[t]
    if t in (0x11,0x12): return tdname(data&0xffffffff)
    if t==0x15:
        g=data; base=typeptr_name(rdq(g)); inst=rdq(g+8)
        if inst:
            n=rdq(inst); argv=rdq(inst+8)
            args=[typeptr_name(rdq(argv+8*i)) for i in range(min(n,6))]
            base=re.sub(r'`\d+$','',base)+'<'+','.join(args)+'>'
        return base
    if t==0x1d: return typeptr_name(data)+'[]'
    if t in (0x13,0x1e): return 'T'
    return f'type{t:x}'
def typename(i): return typeptr_name(rdq(TYPES+8*i))
def mdef(i):
    nm,decl=struct.unpack_from('<IH',b,ME+32*i); return f'{tdname(decl)}::{s(nm)}'
def rdv(va,fmt):
    rva=va-p.base
    for nm,v,vs,ra,rs in p.secs:
        if v<=rva<v+max(vs,rs): return struct.unpack_from(fmt,p.b,ra+rva-v)
def mspec(i):
    md,ci,mi=rdv(SPECS+12*i,'<iii')
    return mdef(md)+'<spec>'
def fieldref(i):
    ti,fi=struct.unpack_from('<II',b,FR+8*i)
    tn=typename(ti); 
    return f'{tn}.field#{fi}'
amap={int(k,16):v for k,v in json.load(open('addrmap.json')).items()}
CR=int(os.environ.get('CODEREG','0x183539800'),16); GMP=p.q(CR+24)
def load_gmt():
    rva=GMT-p.base
    for nm,v,vs,ra,rs in p.secs:
        if v<=rva<v+vs: off=ra+rva-v
    for k in range(GMTN):
        gi,mi,ii,ai=struct.unpack_from('<iiii',p.b,off+16*k)
        va=rdq(GMP+8*mi)
        if va and va not in amap:
            try: amap[va]=mspec(gi).replace('<spec>','<>')
            except Exception: pass
load_gmt()
def usage(va):
    v=rdq(va)
    if v is None or not (v&1) or v>>32: return None
    t=(v>>29)&7; i=(v&0x1FFFFFFE)>>1
    try:
        if t==5:
            from pe import Meta
            return 'STR'+json.dumps(META.lit(i))[:120]
        if t==1: return 'class '+typename(i)
        if t==2: return 'type '+typename(i)
        if t==3: return 'method '+mdef(i)
        if t==6: return 'method '+mspec(i)
        if t==4: return 'field '+fieldref(i)
    except Exception as e: return f'usage{t}:{i}?'
META=Meta()
import os
FOFF={}
def _load_foff():
    cur=None; stack=[]
    tdecl=re.compile(r'^(\t*)(?:[\w\[\]]+\s)*?(?:class|struct)\s+([^\s:{(]+)')
    for f in os.listdir('cs'):
        ns=''; stack=[]; pend=None
        for line in open('cs/'+f,encoding='utf-8',errors='replace'):
            if line.startswith('namespace '): ns=line.split()[1].rstrip(';')+'.'; stack=[]; continue
            mc=re.match(r'^(\t*)\}\s*$',line)
            if mc: stack=[x for x in stack if x[0]<len(mc.group(1))]; continue
            m=tdecl.match(line)
            if m and '(' not in line:
                d=len(m.group(1)); stack=[x for x in stack if x[0]<d]; stack.append((d,m.group(2))); continue
            st0=line.strip()
            if re.match(r'(public|private|internal|protected)( readonly| new)* static (?!readonly class)(?!class)(?!extern)[^(]*;$',st0) and ' const ' not in st0 and '=>' not in st0:
                cls=ns+'+'.join(x[1] for x in stack); dct=FOFF.setdefault((cls,True),{})
                toks=st0.rstrip(';').split('=')[0].split(); nm=toks[-1]; ty=toks[-2]
                sz={'bool':1,'byte':1,'sbyte':1,'short':2,'ushort':2,'char':2,'int':4,'uint':4,'float':4,'long':8,'ulong':8,'double':8}.get(ty,8)
                cur=dct.get('_end',0); cur=(cur+sz-1)//sz*sz; dct[cur]=nm; dct['_end']=cur+sz
                continue
            m=re.search(r'FieldOffset\(Offset = "0x([0-9A-F]+)"',line)
            if m: pend=int(m.group(1),16); continue
            if pend is not None:
                st=line.strip()
                if st.startswith('['): continue
                nm=st.rstrip(';').split('=')[0].split()[-1]
                cls=ns+'+'.join(x[1] for x in stack)
                FOFF.setdefault((cls,'static' in st.split('(')[0]),{})[pend]=nm; pend=None
_load_foff()
REGS={}
import subprocess
IDIR=os.environ.get('INTEROP_DIR',os.path.expanduser('~/Desktop/Projects/suzerain/lab/interop/4.0.0'))+'/'
SZ={'bool':1,'byte':1,'sbyte':1,'short':2,'ushort':2,'char':2,'int':4,'uint':4,'float':4,'long':8,'ulong':8,'double':8}
@functools.lru_cache(None)
def static_offsets(cls):
    if '+' in cls or '<' in cls: return None
    os.makedirs('interop_types',exist_ok=True)
    cf=f'interop_types/{cls}.cs'
    if not os.path.exists(cf):
        txt=''
        for dll in ['Assembly-CSharp.dll','Il2CppVeinsRuntime.dll','Il2CppSuzerain.Data.dll','Il2CppSuzerain.Runtime.dll']:
            r=subprocess.run([os.path.expanduser('~/.dotnet/tools/ilspycmd'),'-t','Il2Cpp.'+cls,IDIR+dll],capture_output=True,text=True)
            if 'class '+cls in r.stdout or 'struct '+cls in r.stdout: txt=r.stdout; break
        open(cf,'w').write(txt)
    txt=open(cf).read()
    order=re.findall(r'^\tprivate static readonly System.IntPtr NativeFieldInfoPtr_(\w+);',txt,re.M)
    props=dict((n,(st,t)) for st,t,n in re.findall(r'^\tpublic unsafe (static )?(.+?) (\w+)\n\t\{',txt,re.M))
    out={}; cur=0
    for n in order:
        st,t=props.get(n,(None,None))
        if not st: continue
        sz=SZ.get(t,8) if not t.endswith('Enum') else 4
        cur=(cur+sz-1)//sz*sz; out[cur]=n; cur+=sz
    return out
def ann(line):
    m=re.match(r'mov (\w+),\[(18[0-9A-F]{7})h\]',line)
    if m:
        u=usage(int(m.group(2),16)) or ''
        if u.startswith('class '): REGS[m.group(1)]=('C',u[6:])
        else: REGS.pop(m.group(1),None)
    else:
        m=re.match(r'mov (\w+),\[(\w+)\+0B8h\]',line)
        if m and REGS.get(m.group(2),('',''))[0]=='C': REGS[m.group(1)]=('S',REGS[m.group(2)][1])
        else:
            m2=re.search(r'\[(\w+)\+([0-9A-F]+)h\]',line)
            if m2 and REGS.get(m2.group(1),('',''))[0]=='S':
                cls=REGS[m2.group(1)][1]; nm=(static_offsets(cls) or {}).get(int(m2.group(2),16))
                if nm: line=line+f'   ; {cls.split(".")[-1]}.{nm}'
            m3=re.match(r'(?:mov|lea|xor|call) (\w+)',line)
            if m3 and not line.startswith('call'): REGS.pop(m3.group(1),None) if not (m2 and m2.group(1)==m3.group(1)) or True else None

    def rep(m):
        a=int(m.group(1),16)
        if a in amap: return amap[a]
        u=usage(a)
        return f'{m.group(0)}<{u}>' if u else m.group(0)
    return re.sub(r'0*(18[0-9A-Fa-f]{7})h?',rep,line)
if __name__=='__main__':
    f,pat=sys.argv[1],sys.argv[2]
    txt=open(f).read().split('\nMethod: ')
    for blk in txt[1:]:
        head=blk.split('\n')[0]
        if not re.search(pat,head): continue
        dis=blk.split('Disassembly:')[1].split('ISIL:')[0]
        print('### '+head)
        for l in dis.strip('\n').split('\n'):
            l=l.strip()
            if 'initialize_runtime' in l or re.match(r'(lea rcx,\[18|call 0*1804895E0)',l): continue
            print('   ',ann(l))
