import re,io,json,zipfile,os
import numpy as np
from text9 import counts
from functools import lru_cache

def unit(x):
    return x/max(float(np.linalg.norm(x)),1e-8)

def features(q,refs,name):
    # Each block compares nearest paper, mean similarity and folder centroid.
    row=[]
    for block in range(3):
        x=np.stack([d[block] for d in refs])
        sims=x@q[block]
        center=x.mean(0)
        row.extend([sims.max(),sims.mean(),unit(center)@q[block],np.linalg.norm(center),name[block]@q[block]])
    w=q[3]
    lex=[sum(v*d[3].get(k,0) for k,v in w.items()) for d in refs]
    row.extend([max(lex),sum(lex)/len(lex),sum(v*w.get(k,0) for k,v in name[3].items()),len(refs),len(w)])
    aligned=np.stack([d[4] for d in refs])
    hits=aligned@q[4]
    row.extend([hits.max(),hits.mean(),unit(aligned.mean(0))@q[4],name[4]@q[4],
                float(q[5]),sum(r[5]!=q[5] for r in refs)/len(refs)])
    return row

def contrasts(x):
    # x has one row per candidate. Compare each option to its strongest rival.
    if len(x)==1: return np.hstack((x,x))
    order=np.partition(x,-2,axis=0)
    rival=np.where(x==order[-1],order[-2],order[-1])
    return np.hstack((x,x-rival))

class Student:
    def __init__(self,folder=None):
        if folder:
            mapping=folder/"align.npz"
            load=lambda n:np.load(folder/(n+'.npy'),allow_pickle=False)
            words=json.loads((folder/'vocab.json').read_text('utf8'))
        else:
            with zipfile.ZipFile(os.environ['R87_ARCHIVE']) as z:
                mapping=io.BytesIO(z.read('assets/align.npz'))
                words=json.loads(z.read('assets/vocab.json'))
                self.gate=json.loads(z.read('assets/gate.json'))
                arrays={n:np.load(io.BytesIO(z.read('assets/'+n+'.npy')),allow_pickle=False)
                        for n in ['idf','w0','s0','w1','s1','w2','s2']}
            load=arrays.__getitem__
        with np.load(mapping,allow_pickle=False) as data:
            self.maps=list(data.values())
        self.vocab={w:i for i,w in enumerate(words)}
        self.idf=load('idf')
        self.blocks=[(load('w'+str(i)),load('s'+str(i))) for i in range(3)]

    @lru_cache(maxsize=2048)
    def encode(self,title,abstract=''):
        terms=counts(title,abstract)
        pairs=[(self.vocab[k],n) for k,n in terms.items() if k in self.vocab]
        idx=np.array([p[0] for p in pairs],dtype='i')
        values=np.sqrt(np.array([p[1] for p in pairs],dtype='f'))*self.idf[idx]
        dense=[unit((values*s[idx])@w[idx].astype('f')) for w,s in self.blocks]
        lex={k:(n**.5)*(float(self.idf[self.vocab[k]]) if k in self.vocab else 7.) for k,n in terms.items()}
        norm=sum(v*v for v in lex.values())**.5 or 1.
        zh=bool(re.search("[一-鿿]",title or abstract[:100]))
        aligned=np.concatenate([d@m if zh else d for d,m in zip(dense,self.maps)])
        return (*dense,{k:v/norm for k,v in lex.items()},unit(aligned),zh)

