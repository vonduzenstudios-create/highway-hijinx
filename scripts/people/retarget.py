import json,gzip,numpy as np
from cmu import f,clip as rawclip
from scipy.spatial.transform import Rotation as Ro
from scipy.ndimage import gaussian_filter1d
meta=json.load(open('meta.json')); NM=[r[0] for r in meta['rig']]; J=np.load('dan.npz')['J']; j={n:J[i] for i,n in enumerate(NM)}
A=np.array([[1,0,0],[0,0,1],[0,-1,0.]])   # CMU z-up to y-up
def clip(k):
    P,Q,dt=rawclip(k); R=Ro.from_quat(Q.reshape(-1,4)[:,[1,2,3,0]]).as_matrix().reshape(len(P),31,3,3)
    return P@A.T, A@R, dt   # columns of R are the body's local axes in y-up world
n1=lambda v:v/np.linalg.norm(v,axis=-1,keepdims=True)
def frame(p,s): p=n1(p); t=n1(np.cross(p,s)); return np.stack([p,np.cross(t,p),t],-1)
def ry(a): c,s=np.cos(a),np.sin(a); o=np.zeros_like(a); i=np.ones_like(a); return np.stack([np.stack([c,o,s],-1),np.stack([o,i,o],-1),np.stack([-s,o,c],-1)],-2)
def heading(P): l=P[...,1,:]-P[...,6,:]; return np.arctan2(-l[...,2],l[...,0])   # yaw that turns +x onto the left side
P0,R0,_=clip('CMU_077_02'); s0=slice(60,160); Y0=ry(heading(P0[s0])); 
def mean_rot(M): U,_,V=np.linalg.svd(M.mean(0)); return U@V
stand={b:mean_rot(np.swapaxes(R0[s0,b],-1,-2)@Y0) for b in range(31)}
# people look down in that take, so read the level head from a walk
PW,RW,_=clip('CMU_007_01'); dw=PW[-1,0]-PW[0,0]; YW=ry(np.full(len(PW),np.arctan2(dw[0],dw[2])))
for b in (14,15): stand[b]=mean_rot(np.swapaxes(RW[:,b],-1,-2)@YW)
# constant offsets and hinge axes in CMU body frames
def off(b,c):
    return np.mean([np.einsum('tji,tj->ti',R[:,b],P[:,c]-P[:,b]).mean(0) for P,R in POOL],0)
POOL=[clip('CMU_'+k)[:2] for k in('077_02','013_26','139_13','016_22','139_16')]
def hinge(b,c,d):
    out=[]
    for P,R in POOL:
        u=n1(P[:,c]-P[:,b]); v=n1(P[:,d]-P[:,c]); x=np.cross(u,v); m=np.linalg.norm(x,axis=1)>.5
        out.append(np.einsum('tji,tj->ti',R[m][:,b],n1(x[m])))
    return n1(np.concatenate(out).mean(0))
C={}
z=np.array([0,0,1.])
for b,n in [(0,'hips'),(11,'spine'),(12,'chest'),(14,'neck'),(15,'head'),(17,'clavL'),(24,'clavR')]: C[n]=(b,stand[b])
for s,(h,r,w,ha,fi,th,fe,ti,fo,to) in {'L':(18,19,20,21,22,23,1,2,3,4),'R':(25,26,27,28,29,30,6,7,8,9)}.items():
    dU=j['fore'+s]-j['arm'+s]; dF=j['hand'+s]-j['fore'+s]; dT=j['shin'+s]-j['thigh'+s]; dS=j['foot'+s]-j['shin'+s]
    ax=n1(np.cross(dU,z)); hx=hinge(h,r,w)
    C['arm'+s]=(h,frame(off(h,r),hx)@frame(dU,ax).T)
    # the hinge axis is shared, so read it in the forearm's own frame
    hr=np.mean([np.einsum('tji,tjk,k->ti',R[:,r],R[:,h],hx).mean(0) for P,R in POOL],0)
    C['fore'+s]=(r,frame(off(r,w),hr)@frame(dF,ax).T)
    dH=j['middle1'+s]-j['hand'+s]; dTh=j['thumb2'+s]-j['hand'+s]
    C['hand'+s]=(ha,frame(off(ha,fi),off(ha,th))@frame(dH,dTh).T)
    kx=n1(np.cross(dT,-z)); hk=hinge(fe,ti,fo); hs=np.mean([np.einsum('tji,tjk,k->ti',R[:,ti],R[:,fe],hk).mean(0) for P,R in POOL],0)
    C['thigh'+s]=(fe,frame(off(fe,ti),hk)@frame(dT,kx).T); C['shin'+s]=(ti,frame(off(ti,fo),hs)@frame(dS,kx).T)
    for b,n in((fo,'foot'),(to,'toe')):
        # flat on the ground in the standing frame, turned the way the foot points
        d=n1((P0[s0,to]-P0[s0,fo])*[1,0,1]); r=n1((j['toe'+s]-j['foot'+s])*[1,0,1]); a=np.arctan2(d[:,0],d[:,2])-np.arctan2(r[0],r[2])
        C[n+s]=(b,mean_rot(np.swapaxes(R0[s0,b],-1,-2)@ry(a)))
KEYS=list(C); LEG=(P0[s0,0,1]).mean(); MYLEG=j['hips'][1]
def make(k,t0=0,t1=None,loop=False,travel=False,minv=.3):
    P,R,dt=clip('CMU_'+k); a=int(t0/dt); b=len(P) if t1 is None else int(t1/dt); P,R=P[a:b],R[a:b]
    if loop:
        # best cycle: two frames with the same pose and pose velocity
        H=ry(-heading(P)); L=np.einsum('tij,tbj->tbi',H,P-P[:,:1]).reshape(len(P),-1); V=np.gradient(L,axis=0)*6; L=np.hstack([L,V])
        lo,hi=[int(x/dt) for x in (loop if loop is not True else (.6,1.6))]; best=(1e9,0,0)
        for i in range(0,len(L)-lo-1):
            d=np.linalg.norm(L[i+lo:i+hi+1]-L[i],axis=1); st=P[i+lo:i+hi+1,0][:,[0,2]]-P[i,0,[0,2]]; d=d+9e3*(np.linalg.norm(st,axis=1)/(np.arange(lo,lo+len(d))*dt)<minv); q=int(d.argmin())
            if d[q]<best[0]: best=(d[q],i,i+lo+q)
        err,i,e=best; print('  loop',k,'err %.2f'%err,'frames',i,e,'%.2fs'%((e-i)*dt),end=' ')
        P,R=P[i:e+1],R[i:e+1]
    if travel or loop: d=P[-1,0]-P[0,0]; h=np.arctan2(d[0],d[2])*np.ones(len(P))
    else: h=np.ones(len(P))*heading(P[:10]).mean()
    H=ry(-h); G=np.stack([H@R[:,C[n][0]]@C[n][1] for n in KEYS],1); root=np.einsum('tij,tj->ti',H,P[:,0]-P[0,0]*[1,0,1])/LEG
    speed=np.linalg.norm(P[-1,0,[0,2]]-P[0,0,[0,2]])/((len(P)-1)*dt)/LEG
    q=Ro.from_matrix(G.reshape(-1,3,3)).as_quat().reshape(len(P),len(KEYS),4)
    for t in range(1,len(q)): s=np.sign((q[t]*q[t-1]).sum(-1)); s[s==0]=1; q[t]*=s[:,None]
    if loop:
        n=len(q)-1; T=np.arange(n+1)/n; root[:,2]-=T*root[-1,2]; root[:,0]-=T*root[-1,0]
        # spread the small mismatch over the cycle, then drop the repeated frame
        qe=q[-1]*np.sign((q[-1]*q[0]).sum(-1))[:,None]; 
        q=q+(T[:,None,None])*(q[0]-qe)[None]*1.0; root=root+T[:,None]*(root[0]-root[-1])[None]; q,root=q[:-1],root[:-1]
    q=n1(q); print(k,'len %.1fs speed %.2f m/s'%(len(q)*dt,speed*LEG)); return dict(q=q,root=root,dt=dt,speed=speed,loop=bool(loop))
if __name__=='__main__':
    CL={'idle':make('077_02',1,14),'wait':make('040_10',3,24),'rant':make('013_26',.5,16),'rave':make('013_28',4,20),
     'walk':make('007_01',loop=(.8,1.4)),'stroll':make('007_04',loop=(.8,1.7)),'limp':make('091_24',loop=(.9,1.9),minv=.45),'jog':make('016_35',loop=(.45,.9),minv=2.2),'run':make('016_55',loop=(.45,.9),minv=3.4),'sprint':make('143_02',loop=(.54,.9),minv=4.3),
     'upFront':make('139_16'),'upBack':make('140_08')}
    head=[];buf=b''
    for n,c in CL.items():
        q=np.round(c['q']*32767).astype('<i2'); r=np.round(c['root']*16384).astype('<i2'); r=np.concatenate([r,np.zeros((len(r),1),'<i2')],1)
        d=np.concatenate([r[:,None],q],1).astype('<i2'); head.append(dict(name=n,frames=len(q),dt=round(c['dt'],5),speed=round(float(c['speed']),4),loop=c['loop'],at=len(buf)//2)); buf+=d.tobytes()
    h=json.dumps(dict(bones=KEYS,clips=head)).encode(); h+=b' '*(-len(h)%4)
    open('out/motion.bin','wb').write(gzip.compress(len(h).to_bytes(4,'little')+h+buf,9)); print(len(buf)//1024,'KB raw')
