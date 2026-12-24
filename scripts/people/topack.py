import numpy as np,json,sys
m=json.load(open('meta.json'))
for p in m['people']:
    z=np.load(p['id']+'.npz')
    with open(p['id']+'.raw','wb') as f:
        arrs=dict(P=z['P'].astype('f4'),N=z['N'].astype('f4'),U=z['U'].astype('f4'),JI=z['JI'].astype('u1'),JW=z['JW'].astype('f4'),K=z['K'].astype('u1'),M=z['M'].astype('f4'),I=z['I'].astype('u4'),J=z['J'].astype('f4'))
        h=json.dumps({k:[list(v.shape),v.dtype.str] for k,v in arrs.items()}).encode(); f.write(len(h).to_bytes(4,'little')+h)
        for v in arrs.values(): f.write(v.tobytes())
