import os
import gzip,json,struct,numpy as np
T={'Uint32Array':np.uint32,'Float32Array':np.float32,'Uint16Array':np.uint16,'Int16Array':np.int16,'Uint8Array':np.uint8,'Int32Array':np.int32,'Int8Array':np.int8}
A=os.environ['PEOPLE_DATA']+'/ara3d-data/assets/'
def load(f):
    d=gzip.open(A+f).read(); assert d[:4]==b'MHP1'
    n=struct.unpack('<I',d[4:8])[0]; h=json.loads(d[8:8+n]); base=8+n; base=(base+3)//4*4
    out={a['name']:np.frombuffer(d,T[a['type']],a['length'],base+a['offset']) for a in h['arrays']}
    return h['meta'],out
