import os
import h5py,numpy as np
f=h5py.File(os.environ['PEOPLE_DATA']+'/cmu.h5')
BN=['root','lhip','lfemur','ltibia','lfoot','ltoes','rhip','rfemur','rtibia','rfoot','rtoes','lowerback','upperback','thorax','lowerneck','upperneck','head','lclav','lhum','lrad','lwrist','lhand','lfing','lthumb','rclav','rhum','rrad','rwrist','rhand','rfing','rthumb']
BI={n:i for i,n in enumerate(BN)}
def clip(k):
    w=f[k]['walkers/walker_0']; P=w['body_positions'][:].T.reshape(-1,31,3).astype(float); Q=w['body_quaternions'][:].T.reshape(-1,31,4).astype(float)
    return P,Q,float(f[k].attrs['dt'])
