"""Builds the game's people from MakeHuman data (CC0). Output: one binary and two textures per person."""
import json, sys, os, numpy as np
from PIL import Image, ImageFilter
from pack import load, A
import warnings; warnings.filterwarnings('ignore')
OUT='out/'; os.makedirs(OUT,exist_ok=True)
class Lazy(dict):
    def __missing__(s,k):
        if 'f' not in s.__dict__ or s.pid!=os.getpid(): s.f=np.load(os.environ['PEOPLE_DATA']+'/makehuman/data/targets.npz'); s.pid=os.getpid()
        s[k]=s.f[k]; return s[k]
Z=Lazy()
BM,B=load('base.pack')
CAT=json.load(open(A+'catalog.json'))
base=B['positions'].reshape(-1,3).astype(np.float64)
BONES=[b['name'] for b in BM['bones']]; BINFO={b['name']:b for b in BM['bones']}

# ---- the game's skeleton: name -> (parent, MakeHuman joint that is its origin)
F=['thumb','index','middle','ring','pinky']
RIG=[('hips',None,'root'),('spine','hips','spine04'),('chest','spine','spine02'),('neck','chest','neck01'),('head','neck','head'),
     ('eyeL','head','eye.L'),('eyeR','head','eye.R')]
for s in 'LR':
    RIG+=[('clav'+s,'chest','clavicle.'+s),('arm'+s,'clav'+s,'upperarm01.'+s),('armTwist'+s,'arm'+s,'upperarm02.'+s),
          ('fore'+s,'arm'+s,'lowerarm01.'+s),('foreTwist'+s,'fore'+s,'lowerarm02.'+s),('hand'+s,'fore'+s,'wrist.'+s)]
    for i,f in enumerate(F):
        for k in range(1,4): RIG.append((f'{f}{k}{s}', f'hand{s}' if k==1 else f'{f}{k-1}{s}', f'finger{i+1}-{k}.{s}'))
    RIG+=[('thigh'+s,'hips','upperleg01.'+s),('shin'+s,'thigh'+s,'lowerleg01.'+s),('foot'+s,'shin'+s,'foot.'+s),('toe'+s,'foot'+s,'toe3-1.'+s)]
NAMES=[r[0] for r in RIG]; IDX={n:i for i,n in enumerate(NAMES)}
own={r[2]:r[0] for r in RIG}
own.update({'spine05':'hips','spine03':'spine','spine01':'chest','neck02':'neck','neck03':'neck','pelvis.L':'hips','pelvis.R':'hips'})
for s in 'LR':
    own.update({f'shoulder01.{s}':'clav'+s,f'upperleg02.{s}':'thigh'+s,f'lowerleg02.{s}':'shin'+s})
    for t in range(1,6): own[f'toe{t}-1.{s}']='toe'+s
def resolve(b):
    while b not in own: b=BINFO[b]['parent']
    return IDX[own[b]]
MAP=np.array([resolve(b) for b in BONES])
W=np.zeros((len(base),len(NAMES)))
off=B['wOff']
for v in range(len(base)):
    for k in range(off[v],off[v+1]): W[v,MAP[B['wBone'][k]]]+=B['wVal'][k]

def target(name,w,pos):
    i=Z['targets/'+name+'.index']; v=Z['targets/'+name+'.vector']
    pos[i]+=v*(1e-3*w)

def macro(c):
    p=base.copy(); g=c['sex']; old=min(1,max(0,(c['age']-25)/65)); ages=[('young',1-old),('old',old)]
    def axis(x,lo,mid,hi): return [(mid,1-abs(x)),(hi if x>0 else lo,abs(x))]
    mus=axis(c.get('muscle',0),'minmuscle','averagemuscle','maxmuscle'); wei=axis(c.get('weight',0),'minweight','averageweight','maxweight')
    for a,wa in ages:
        for r,wr in c['race'].items(): 
            if wa*wr: target(f'macrodetails/{r}-{g}-{a}',wa*wr,p)
        for m,wm in mus:
            for w,ww in wei:
                f=wa*wm*ww
                if f<=0: continue
                target(f'macrodetails/universal-{g}-{a}-{m}-{w}',f,p)
                h=c.get('height',0)
                if h: target(f'macrodetails/height/{g}-{a}-{m}-{w}-{"max" if h>0 else "min"}height',f*abs(h),p)
                target(f'macrodetails/proportions/{g}-{a}-{m}-{w}-idealproportions',f*c.get('ideal',.35),p)
    for n,w in c.get('face',{}).items(): target(n,w,p)
    return p

E='expression/units/{r}/'
MORPHS={ # what the face can do
 'blink':{'eye-left-closure':1,'eye-right-closure':1},
 'wide':{'eye-left-opened-up':1,'eye-right-opened-up':1},
 'browUp':{'eyebrows-left-up':.7,'eyebrows-right-up':.7,'eyebrows-left-inner-up':.8,'eyebrows-right-inner-up':.8},
 'browDown':{'eyebrows-left-down':1,'eyebrows-right-down':1,'nose-left-elevation':.35,'nose-right-elevation':.35},
 'open':{'mouth-open':1},
 'stretch':{'mouth-retraction':1,'mouth-depression-retraction':.8,'mouth-part-later':.6},
 'snarl':{'mouth-upward-retraction':.9,'nose-left-elevation':1,'nose-right-elevation':1,'nose-left-dilatation':.8,'nose-right-dilatation':.8,'mouth-parling':.6},
 'press':{'mouth-compression':1,'mouth-depression':.5},
 'round':{'mouth-protusion':1,'mouth-eversion':.5},
 'squint':{'eye-left-slit':1,'eye-right-slit':1},
}
def morph(name,race):
    d=np.zeros_like(base)
    for n,w in MORPHS[name].items(): target(E.format(r=race)+n,w,d)
    return d

def tri_faces(sizes,fv,fu):
    out=[];o=0
    for n in map(int,sizes):
        for k in range(1,n-1): out.append([(fv[o+j],fu[o+j]) for j in (0,k,k+1)])
        o+=n
    return np.array(out)   # T,3,2

def fit(px,p):
    m,a=load(px); r=a['refs'].reshape(-1,3); w=a['weights'].reshape(-1,3).astype(float); o=a['offsets'].reshape(-1,3).astype(float)
    s=np.ones(3)
    if m.get('scale'):
        for k in range(3):
            if m['scale'][k]: i,j,d=m['scale'][k]; s[k]=abs(p[i,k]-p[j,k])/d
    pos=(p[r]*w[...,None]).sum(1)+o*s
    sw=np.clip((W[r]*np.abs(w)[...,None]).sum(1),0,None); sw/=sw.sum(1,keepdims=True)
    return m,a,pos,sw,lambda d:(d[r]*w[...,None]).sum(1)

from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
_fu=B['faceUVs'].reshape(-1,4); _n=len(B['uvs'])//2
_,ISL=connected_components(coo_matrix((np.ones(len(_fu)*3),(np.repeat(_fu[:,0],3),_fu[:,1:].ravel())),(_n,_n)))
HEADISL=ISL[int(np.argmin(np.hypot(B['uvs'][::2]-.8,1-B['uvs'][1::2]-.5)))]

# ---- atlas layout, pixels in a 2048x1024 sheet
SHEET=(2048,1024)
BOX={'head':(0,0,544,1024),'cloth':(544,0,800,800),'hair':(1344,0,704,560),'skin':(1344,560,464,464),'shoe':(1808,560,240,240),
     'eye':(1808,800,112,112),'teeth':(1924,800,112,112),'lash':(544,800,224,224),'brow':(768,800,224,224)}
HEAD=(.635,.178,1.0,.856)  # part of the skin sheet that holds the head (image space)
PART={'skin':0,'cloth':1,'hair':2,'eye':3,'shoe':4,'mouth':5}
def tex(f,mode='RGBA'): return Image.open(A+'textures/'+f).convert(mode)
def hexc(h): return np.array([int(h[i:i+2],16) for i in (1,3,5)],float)

def paste(sheet,im,box):
    x,y,w,h=BOX[box]; sheet.paste(im.resize((w,h),Image.LANCZOS),(x,y))
def bleed(im):
    """Spreads colour under transparent texels so hair edges do not go dark."""
    a=np.asarray(im).astype(float); al=a[...,3:]/255; acc=a[...,:3]*al; wt=al.copy()
    small=im
    for r in (2,6,18,60):
        q=Image.fromarray(np.clip(a[...,:3]*al,0,255).astype(np.uint8)).filter(ImageFilter.BoxBlur(r)); m=Image.fromarray((al[...,0]*255).astype(np.uint8)).filter(ImageFilter.BoxBlur(r))
        k=(1-np.clip(wt,0,1)); mm=np.asarray(m)[...,None]/255.; acc+=k*np.asarray(q).astype(float); wt+=k*mm
    rgb=acc/np.maximum(wt,1e-3); return np.clip(rgb,0,255)

def uniform(cl,so):
    """Turns the striped shirt and jeans of male_casualsuit03 into a police uniform. Folds come from the normal map."""
    from scipy.ndimage import label
    from PIL import ImageDraw
    n=len(cl); lab,k=label(np.abs(so-np.median(so[-40:,:200]))>14); size=np.bincount(lab.ravel()); size[0]=0; legs=np.isin(lab,np.argsort(-size)[:2])
    rng=np.random.default_rng(4); grain=np.asarray(Image.fromarray((rng.random((n,n))*255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(.8))).astype(float)/127.5-1
    lum=cl@[.3,.59,.11]; soft=np.asarray(Image.fromarray(lum.astype(np.uint8)).filter(ImageFilter.GaussianBlur(9))).astype(float)
    seam=np.clip((lum-soft)/60,-.5,.5)
    out=np.where(legs[...,None],np.array([25,28,37.])*(1+.5*seam+.12*grain)[...,None],np.array([33,42,66.])*(1+.1*grain)[...,None])
    im=Image.fromarray(np.clip(out,0,255).astype(np.uint8)); d=ImageDraw.Draw(im); e=n/800; line=lambda pts,col,w: d.line([(x*e,y*e) for x,y in pts],fill=col,width=max(1,round(w*e)))
    dark,lite=(20,26,43),(46,56,84)
    # Button front, chest pockets with pointed flaps, stitching.
    line([(110,560),(108,775)],dark,1.4)
    for y in (612,640,664,689,714,740): d.ellipse([(96-3)*e,(y-3)*e,(96+3)*e,(y+3)*e],fill=(150,146,132))
    for x0,x1,y in ((126,170,612),(690,734,270)):
        line([(x0,y),(x0,y+46),((x0+x1)/2,y+52),(x1,y+46),(x1,y),(x0,y)],dark,1.6); line([(x0,y+12),((x0+x1)/2,y+20),(x1,y+12)],dark,1.8); line([(x0,y+14),((x0+x1)/2,y+22),(x1,y+14)],lite,.8)
        d.ellipse([((x0+x1)/2-2.4)*e,(y+12.6)*e,((x0+x1)/2+2.4)*e,(y+17.4)*e],fill=(150,146,132))
    # Shoulder patches: a shield, on both halves of each sleeve so it wraps round the outside.
    for x,y,dx,dy in ((712,512,1,0),(484,610,-1,0),(488,728,-1,0),(62,478,0,-1)):
        q=lambda a,b:((x+a*dx-b*dy)*e,(y+a*dy+b*dx)*e)
        shield=lambda r:[q(r,-r*.86),q(r*.9,0),q(r,r*.86),q(-r*.1,r*.86),q(-r*.75,r*.5),q(-r*1.1,0),q(-r*.75,-r*.5),q(-r*.1,-r*.86)]
        d.polygon(shield(19),fill=(164,132,58)); d.polygon(shield(16.6),fill=(28,38,66)); d.polygon([q(5,-10),q(5,10),q(9,10),q(9,-10)],fill=(176,146,72)); (cx,cy)=q(-1,0); d.ellipse([cx-5*e,cy-5*e,cx+5*e,cy+5*e],fill=(176,146,72))
    return np.asarray(im).astype(float)

def build(i,c):
    p=macro(c); race=max(c['race'],key=c['race'].get)
    parts=[]
    cut=np.zeros(len(base),bool)
    def proxy(kind,pid,part,box):
        file=next(o for o in CAT[kind] if o['id']==pid) if kind in CAT and isinstance(CAT[kind],list) else CAT[kind]
        f=file['file'] if isinstance(file,dict) else file
        m,a,pos,sw,mv=fit(f,p)
        if len(a.get('deleteVerts',[])): cut[a['deleteVerts']]=True
        if kind=='teeth': cx=pos[:,2].max(); pos=pos*[.88,1,1]; pos[:,2]=cx-.07-(cx-pos[:,2])*1.02
        tr=tri_faces(a['faceSizes'],a['faceVerts'],a['faceUVs'])
        if kind=='eyeMesh':
            # The clear cornea is painted with one flat dot in the corner. The game has no use for a second shell.
            u=a['uvs'].reshape(-1,2); far=lambda n:(u[tr[:,:,1],0]>.85).all(1)&((u[tr[:,:,1],1]<.15).all(1)|(u[tr[:,:,1],1]>.85).all(1)); k=far(0); print('cornea',k.sum(),'of',len(tr)); tr=tr[~k]
        parts.append(dict(pos=pos,W=sw,mv=mv,tri=tr,uv=a['uvs'].reshape(-1,2).astype(float),part=PART[part],box=box,z=m['zDepth']))
        return file
    outfit=proxy('outfits',c['outfit'],'cloth','cloth'); shoes=proxy('shoes',c['shoes'],'shoe','shoe')
    hair=proxy('hair',c['hair'],'hair','hair') if c.get('hair') else None
    proxy('eyeMesh','','eye','eye'); teeth=proxy('teeth','teeth_base','mouth','teeth')
    lash=proxy('eyelashes','eyelashes01','hair','lash')
    brow=proxy('eyebrows',c.get('brow','eyebrow001'),'hair','brow')
    fv=B['faceVerts'].reshape(-1,4); fu=B['faceUVs'].reshape(-1,4)
    keep=~cut[fv].all(1)
    fv,fu=fv[keep],fu[keep]
    parts.insert(0,dict(pos=p,W=W,mv=lambda d:d,tri=tri_faces([4]*len(fv),fv.ravel(),fu.ravel()),uv=B['uvs'].reshape(-1,2).astype(float),part=0,box='skin',z=0))
    P=[];N=[];U=[];S=[];K=[];M=[];I=[];n0=0
    deltas={k:morph(k,race) for k in MORPHS}
    for q in parts:
        t=q['tri']; pos=q['pos']
        # smooth normals on the welded surface
        a,b,cc=(pos[t[:,k,0]] for k in range(3)); fn=np.cross(b-a,cc-a); nn=np.zeros_like(pos)
        for k in range(3): np.add.at(nn,t[:,k,0],fn)
        nn/=np.maximum(np.linalg.norm(nn,axis=1,keepdims=True),1e-9)
        key=t.reshape(-1,2); uq,inv=np.unique(key,axis=0,return_inverse=True); inv=inv.reshape(-1,3)
        v,u=uq[:,0],uq[:,1]; uv=q['uv'][u].copy(); uv[:,1]=1-uv[:,1]
        box=np.empty((len(uv),4)); 
        def place(uv,bx,crop=(0,0,1,1)):
            x,y,w,h=BOX[bx]; m=2.0
            s=(uv-np.array(crop[:2]))/np.array([crop[2]-crop[0],crop[3]-crop[1]]); s=np.clip(s,0,1)
            return np.stack([(x+m+s[:,0]*(w-2*m))/SHEET[0],(y+m+s[:,1]*(h-2*m))/SHEET[1]],1)
        if q['box']=='skin':
            iv=ISL[u]==HEADISL
            uv=np.where(iv[:,None],place(uv,'head',HEAD),place(uv,'skin'))
        else: uv=place(uv,q['box'])
        P.append(pos[v]);N.append(nn[v]);U.append(uv);S.append(q['W'][v]);K.append(np.full(len(v),q['part'])); I.append(inv+n0); n0+=len(v)
        M.append(np.stack([q['mv'](deltas[k])[v] for k in MORPHS],1))
    P,N,U,S,K,M,I=map(np.concatenate,(P,N,U,S,K,M,I))
    # feet on the ground, metres
    y0=P[:,1].min(); P[:,1]-=y0; P*=.1; M=M*.1
    J=[]
    for n,par,j in RIG: J.append((p[BM['joints'][BINFO[j]['head']]].mean(0)-[0,y0,0])*.1)
    def tail(j): return (p[BM['joints'][BINFO[j]['tail']]].mean(0)-[0,y0,0])*.1
    top=np.argsort(-S,1)[:,:4]; w=np.take_along_axis(S,top,1); w/=w.sum(1,keepdims=True)
    # ---- textures
    skin=tex(c['skin'],'RGB'); s=np.asarray(skin).astype(float)*np.array(c.get('skinTint',(1,1,1))); skin=Image.fromarray(np.clip(s,0,255).astype(np.uint8))
    sheet=Image.new('RGBA',SHEET,(0,0,0,255)); sz=skin.size[0]
    paste(sheet,skin.crop([int(v*sz) for v in HEAD]).convert('RGBA'),'head'); paste(sheet,skin.convert('RGBA'),'skin')
    om=outfit['material']; cl=np.asarray(tex(c.get('diffuse',om['diffuse']),'RGB').resize((1024,1024),Image.LANCZOS)).astype(float); al=np.full(cl.shape[:2],255.)
    if c.get('uniform'): cl=uniform(cl,np.asarray(Image.open(A+'textures/'+om['solid']).convert('L').resize((1024,1024),Image.LANCZOS)).astype(float))
    if c.get('shirt'):
        so=np.asarray(Image.open(A+'textures/'+om['solid']).convert('L').resize((1024,1024),Image.LANCZOS)).astype(float); so/=np.median(so); so=1+(so-1)*.3
        mk=np.zeros((1024,1024),bool)
        for x0,y0_,x1,y1 in c['shirt']: mk[int(y0_*1024):int(y1*1024),int(x0*1024):int(x1*1024)]=True
        cl[mk]=np.clip(so[mk][:,None]*205,0,255); al[mk]=170
    paste(sheet,Image.fromarray(np.dstack([cl,al]).astype(np.uint8),'RGBA'),'cloth')
    paste(sheet,tex(shoes['material']['diffuse']),'shoe')
    def cut_out(f,box,col=None,size=1024):
        im=tex(f).resize((size,size),Image.LANCZOS); rgb=bleed(im); a=np.asarray(im)[...,3]
        if col is not None:
            l=rgb@[.3,.59,.11]; m=np.average(l,weights=a+1.); rgb=np.clip((l/m)[...,None]*hexc(col),0,255)
        paste(sheet,Image.fromarray(np.dstack([rgb,a]).astype(np.uint8),'RGBA'),box)
    if hair: cut_out(hair['material']['diffuse'],'hair',c.get('hairColor'))
    cut_out(lash['material']['diffuse'],'lash'); cut_out(brow['material']['diffuse'],'brow',c.get('hairColor'))
    paste(sheet,tex(f"eyes_{c.get('eyes','brown')}.png",'RGB').convert('RGBA'),'eye'); 
    tt=tex(teeth['material']['diffuse'],'RGB'); ta=np.asarray(tt).max(2)>24; ta=np.asarray(Image.fromarray((ta*255).astype(np.uint8)).filter(ImageFilter.MinFilter(3)))
    tv=np.asarray(tt).astype(float); red=(tv[...,0]-tv[...,1])>28; iv=np.array([214,204,184.])*(.8+.2*np.clip(tv.mean(2)/190,0,1))[...,None]; tv[~red]=iv[~red]
    tt=Image.fromarray(tv.astype(np.uint8)).convert('RGBA'); tt.putalpha(Image.fromarray(ta)); paste(sheet,Image.fromarray(np.dstack([bleed(tt),np.full(ta.shape,255.)]).astype(np.uint8),'RGBA'),'teeth')
    sheet.save(f'{OUT}{c["id"]}.webp',quality=86,method=6,exact=True)
    nm=Image.new('RGB',SHEET,(128,128,255))
    if om.get('normal'): paste(nm,tex(om['normal'],'RGB'),'cloth')
    if shoes['material'].get('normal'): paste(nm,tex(shoes['material']['normal'],'RGB'),'shoe')
    nm.resize((1024,512),Image.LANCZOS).save(f'{OUT}{c["id"]}-n.webp',quality=84,method=6)
    np.savez(f'{c["id"]}.npz',P=P,N=N,U=U,JI=top,JW=w,K=K,M=M,I=I,J=np.array(J),crown=P[:,1].max())
    print(c['id'],'verts',len(P),'tris',len(I),'height %.2f'%P[:,1].max(),'atlas KB',os.path.getsize(f'{OUT}{c["id"]}.webp')//1024,os.path.getsize(f'{OUT}{c["id"]}-n.webp')//1024,flush=True)

ca,af,asi='caucasian','african','asian'
TEE=[(0,0,1,.415)]; FTEE=[(0,0,1,.415),(.745,.55,1,.88)]
PEOPLE=[
 dict(id='dan',sex='male',age=29,race={ca:1},muscle=.2,weight=-.1,height=.1,outfit='male_casualsuit04',shoes='shoes05',hair='short02',hairColor='#3a2a1d',skin='skin_young_caucasian_male.jpg',eyes='blue',shirt=TEE),
 dict(id='marcus',sex='male',age=41,race={af:1},muscle=.3,weight=.2,height=.02,outfit='male_casualsuit02',shoes='shoes06',hair='short04',hairColor='#120e0c',skin='skin_middleage_african_male.jpg',eyes='darkbrown',shirt=[(0,0,1,.415),(.8,.4,1,1)]),
 dict(id='walt',sex='male',age=68,race={ca:1},muscle=-.2,weight=.55,height=0,outfit='male_casualsuit03',shoes='shoes01',hair='short01',hairColor='#8d8882',skin='skin_old_caucasian_male.jpg',eyes='grey'),
 dict(id='kenji',sex='male',age=44,race={asi:1},muscle=0,weight=0,height=.08,outfit='male_elegantsuit01',shoes='shoes04',hair='short02',hairColor='#15110f',skin='skin_middleage_asian_male.jpg',eyes='darkbrown'),
 dict(id='andre',sex='male',age=26,race={af:.8,ca:.2},muscle=.5,weight=-.2,height=.12,outfit='male_casualsuit06',shoes='shoes05',hair='short04',hairColor='#0f0c0b',skin='skin_young_african_male.jpg',eyes='brown',shirt=[(0,0,1,.43)]),
 dict(id='ray',sex='male',age=52,race={ca:.8,asi:.2},muscle=.35,weight=.65,height=.05,outfit='male_worksuit01',shoes='shoes02',hair='short04',hairColor='#4a3a2c',skin='skin_middleage_caucasian_male.jpg',eyes='brown'),
 dict(id='luis',sex='male',age=35,race={ca:.6,asi:.4},muscle=.1,weight=.15,height=0,outfit='male_casualsuit05',shoes='shoes01',hair='short01',hairColor='#1b1411',skin='skin_young_asian_male.jpg',skinTint=(.86,.8,.76),eyes='brown'),
 dict(id='emma',sex='female',age=27,race={ca:1},muscle=0,weight=-.15,height=.1,outfit='female_casualsuit01',shoes='shoes06',hair='ponytail01',hairColor='#7a5230',skin='skin_young_caucasian_female.jpg',eyes='green',brow='eyebrow010',shirt=FTEE),
 dict(id='denise',sex='female',age=43,race={af:1},muscle=0,weight=.4,height=0,outfit='toigo_female_suit',shoes='shoes04',hair='bob02',hairColor='#17100d',skin='skin_middleage_african_female.jpg',eyes='darkbrown',brow='eyebrow010'),
 dict(id='mei',sex='female',age=31,race={asi:1},muscle=-.1,weight=-.25,height=.22,outfit='female_casualsuit01',diffuse='outfit_female_casualsuit01_racer.jpg',shoes='shoes05',hair='long01',hairColor='#141010',skin='skin_young_asian_female.jpg',eyes='darkbrown',brow='eyebrow010',shirt=FTEE),
 dict(id='carol',sex='female',age=66,race={ca:1},muscle=-.2,weight=.35,height=.08,outfit='toigo_female_double-breasted_suit',shoes='shoes04',hair='toigo_curled_under_bob',hairColor='#a7a09a',skin='skin_old_caucasian_female.jpg',eyes='blue',brow='eyebrow010'),
 dict(id='sofia',sex='female',age=38,race={ca:.7,asi:.3},muscle=0,weight=.1,height=.1,outfit='female_casualsuit01',shoes='shoes06',hair='toigo_inverted_bob',hairColor='#2a1a13',skin='skin_middleage_caucasian_female.jpg',skinTint=(.92,.86,.8),eyes='brown',brow='eyebrow010',shirt=FTEE),
 # The policeman of the getaway. Not a driver: his files live in src/round/cop.
 dict(id='cop',sex='male',age=47,race={ca:1},muscle=.45,weight=.6,height=.12,outfit='male_casualsuit03',shoes='shoes04',hair='short04',hairColor='#4a3626',skin='skin_middleage_caucasian_male.jpg',eyes='brown',uniform=True),
]
if __name__=='__main__':
    want=sys.argv[1:]
    json.dump(dict(rig=[[n,IDX.get(q,-1) if q else -1] for n,q,_ in RIG],morphs=list(MORPHS),people=[{k:c[k] for k in('id','sex','age')} for c in PEOPLE if not want or c['id'] in want]),open('meta.json','w'))
    from concurrent.futures import ProcessPoolExecutor
    todo=[(i,c) for i,c in enumerate(PEOPLE) if not want or c['id'] in want]
    with ProcessPoolExecutor(4) as ex: list(ex.map(build,*zip(*todo)))
