"""Cartwheels for the player's character, from motion capture. Needs only PEOPLE_DATA/cmu.h5. Writes src/round/moves.json.

Each frame, as whole numbers x 1000: hips (metres, for hips 0.95 m up), rotations of pelvis, spine, chest and head, then for
each arm and leg (left arm, right arm, left leg, right leg) the way to its end in limb lengths and the way its joint points,
then rotations of both feet. He travels toward +z and x is his left when he sets off."""
import json,os,numpy as np
from cmu import f,clip as raw
from scipy.spatial.transform import Rotation as Ro
A=np.array([[1,0,0],[0,0,1],[0,-1,0.]])
def clip(k):
    P,Q,dt=raw('CMU_'+k); return P@A.T, A@Ro.from_quat(Q.reshape(-1,4)[:,[1,2,3,0]]).as_matrix().reshape(len(P),31,3,3), dt
def ry(a): c,s=np.cos(a),np.sin(a); return np.array([[c,0,s],[0,1,0],[-s,0,c]])
def heading(P): l=P[...,1,:]-P[...,6,:]; return np.arctan2(-l[...,2],l[...,0])
def mean(M): U,_,V=np.linalg.svd(np.mean(M,0)); return U@V
n1=lambda v:v/np.linalg.norm(v,axis=-1,keepdims=True)
P0,R0,_=clip('077_02'); s=range(60,160)
stand={b:mean([R0[t,b].T@ry(heading(P0[t])) for t in s]) for b in (0,11,12)}
PW,RW,_=clip('007_01'); d=PW[-1,0]-PW[0,0]; stand[15]=mean([r.T@ry(np.arctan2(d[0],d[2])) for r in RW[:,15]])
for a,b in ((4,5),(9,10)):
    g=n1((P0[60:160,b]-P0[60:160,a])*[1,0,1]); stand[a]=mean([R0[t,a].T@ry(np.arctan2(g[i,0],g[i,2])) for i,t in enumerate(s)])
SCALE=.95/P0[60:160,0,1].mean()
def move(k,t0,t1,fps=30):
    P,R,dt=clip(k); i=np.round(np.arange(t0,t1,1/fps)/dt).astype(int); P,R=P[i],R[i]
    d=P[-1,0]-P[0,0]; H=ry(-np.arctan2(d[0],d[2])); P=(P-P[0,0]*[1,0,1])@H.T; R=H@R; out=[]
    for p,r in zip(P,R):
        row=[*(p[0]*SCALE)]
        for b in (0,11,12,15): row+=[*Ro.from_matrix(r[b]@stand[b]).as_quat()]
        for a,b,c in ((18,19,20),(25,26,27),(2,3,4),(7,8,9)):
            u,w=p[b]-p[a],p[c]-p[a]; L=np.linalg.norm(u)+np.linalg.norm(p[c]-p[b]); e=n1(w); row+=[*(w/L),*n1(u-e*(u@e))]
        for b in (4,9): row+=[*Ro.from_matrix(r[b]@stand[b]).as_quat()]
        out.append(row)
    out=np.array(out)
    v=np.linalg.norm(np.diff(out[:,[0,2]],axis=0),axis=1)*fps; print(k,len(out),'travel %.2f'%out[-1,2],'speed',v.round(1)[::4],'heading start/end',np.degrees(heading(P[[0,-1]])).round())
    print(' hand heights L',(P[:,20,1]*SCALE).round(2)[::3],'R',(P[:,27,1]*SCALE).round(2)[::3]); print(' ankles L',(P[:,4,1]*SCALE).round(2)[::3],'R',(P[:,9,1]*SCALE).round(2)[::3])
    return dict(fps=fps,frames=np.round(out*1000).astype(int).tolist())
json.dump(dict(cartwheel=move('049_08',2.62,4.3)),open(os.path.dirname(os.path.abspath(__file__))+'/../../src/round/moves.json','w'),separators=(',',':'))
