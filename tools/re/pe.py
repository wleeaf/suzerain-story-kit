"""Read GameAssembly.dll sections and string literals from global-metadata.dat (IL2CPP metadata v39)."""
import struct
import os
GAME=os.environ.get('SUZERAIN_DIR',os.path.expanduser('~/.local/share/Steam/steamapps/common/Suzerain'))
GA=os.path.join(GAME,'GameAssembly.dll')
MD=os.path.join(GAME,'Suzerain_Data/il2cpp_data/Metadata/global-metadata.dat')
class PE:
    def __init__(s,p=GA):
        s.b=open(p,'rb').read(); b=s.b
        e=struct.unpack_from('<I',b,0x3c)[0]; n=struct.unpack_from('<H',b,e+6)[0]; opt=struct.unpack_from('<H',b,e+20)[0]
        s.base=struct.unpack_from('<Q',b,e+24+24)[0]; s.secs=[]
        o=e+24+opt
        for i in range(n):
            name,vs,va,rs,ra=struct.unpack_from('<8sIIII',b,o+40*i); s.secs.append((name.rstrip(b'\0').decode(),va,vs,ra,rs))
    def q(s,va):
        rva=va-s.base
        for nm,v,vs,ra,rs in s.secs:
            if v<=rva<v+max(vs,rs):
                off=rva-v
                return struct.unpack_from('<Q',s.b,ra+off)[0] if off+8<=rs else 0
        return None
class Meta:
    def __init__(s,p=MD):
        b=open(p,'rb').read(); s.b=b
        h=struct.unpack_from('<64I',b,0)
        s.lo,_,s.lc=h[2],h[3],h[4]; s.do=h[5]
    def lit(s,i):
        a,c=struct.unpack_from('<II',s.b,s.lo+4*i)
        return s.b[s.do+a:s.do+c].decode('utf-8','replace')
