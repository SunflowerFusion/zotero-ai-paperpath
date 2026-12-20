"""R9 local inference. No query labels, network, or persistent user embeddings."""
from student import Student, features, contrasts
import math
import numpy as np

class R86Engine:
    tau=.85

    feature_names=range(26)
    gate_names=range(52)
    def __init__(self,verbose=False):
        self.student=Student()

    def score(self,x):
        gate=self.student.gate if len(x)==52 else self.student.gate["legacy"]
        total=gate['bias']
        for tree in gate['trees']:
            i=0
            while True:
                k,cut,left,right,val=tree[i]
                if not left:
                    total+=val
                    break
                i=left if x[k]<=cut else right
        return 1/(1+math.exp(-total))

    def classify(self,snapshot,query_id):
        return self.classify_batch(snapshot,[query_id])[0]

    def classify_batch(self,snapshot,query_ids):
        relaxed=snapshot.get('mode')=='relaxed'
        fine,wide,lead=(.75,.54,.15) if relaxed else (.85,.73,.20)
        wide_lead=lead
        ids=set(map(str,query_ids))
        docs={str(d['id']):d for d in snapshot['docs']}
        groups={str(c['id']):[] for c in snapshot['collections']}
        for k,d in docs.items():
            if k in ids:continue
            for c in set(map(str,d.get('collections',[]))):
                if c in groups:groups[c].append(k)
        cols=[c for c in snapshot['collections'] if groups[str(c['id'])]]
        if not cols: raise ValueError('No populated collection')
        def encode(k):
            d=docs[k]
            tags=d.get("keywords") or []
            keywords=" ".join(dict.fromkeys(t.strip()[:64] for t in tags[:20] if isinstance(t,str) and not t.startswith(("#","/"))))
            return self.student.encode((d.get('title') or '')[:800],(keywords+" "+(d.get('abstract') or ''))[:1600])
        by_id={str(c['id']):c for c in snapshot['collections']}
        def lineage(c):
            path=[]
            while c:
                cid=str(c['id'])
                if cid in path:raise ValueError('Circular collection hierarchy')
                path.append(cid)
                c=by_id.get(str(c.get('parent')))
            return path[::-1]
        paths=[lineage(c) for c in cols]

        def references(cid,members):
            members=sorted(members,key=lambda k:bool(docs[k].get("corrected")))
            if len(members)>48:
                members=[members[i] for i in np.linspace(0,len(members)-17,32,dtype=int)]+members[-16:]
            return ([encode(k) for k in members],self.student.encode(by_id[cid].get("name") or ""),
                    [encode(k) for k in members if docs[k].get("corrected")])

        refs=[references(str(c['id']),groups[str(c['id'])]) for c in cols]
        # Score the existing hierarchy separately. Direct and inherited memberships
        # are deduplicated; a paper never competes against its own parent.
        pooled={}
        for path in paths:
            for cid in path:
                pooled.setdefault(cid,{}).update(dict.fromkeys(groups[path[-1]]))
        pooled_refs={}
        def ranking(pairs,q):
            raw=np.array([features(q,refs,name) for refs,name,_ in pairs])
            values=[self.score(row) for row in contrasts(raw)]
            legacy=contrasts(raw[:,:20])
            winners=np.max(raw[:,[2,7,12,22]],axis=0)
            evidence=[]
            for i,(_,_,corrections) in enumerate(pairs):
                row=raw[i]
                name=float(row[23])
                content=float(row[22])
                votes=int(np.sum((raw[i,[2,7,12,22]]==winners)&(winners>0)))
                old=self.score(legacy[i])
                cross=row[25]>.5
                blend=.90 if cross else 0.
                new=values[i]
                values[i]=blend*new+(1-blend)*old
                # High scores require both gates to support the same-language match.
                if not cross and max(new,old)>=.75 and min(new,old)<.5:
                    values[i]=min(values[i],min(old,new))

                rival=max((x for j,x in enumerate(raw[:,23]) if j!=i),default=0.)
                conflict=rival-name>.19 and votes<3
                support=max((float(q[4]@d[4]) for d in corrections),default=0.)
                delta=(.10 if conflict else 0.)+(.06 if votes==0 and len(pairs)>1 else 0.)
                if row[18]<2:delta+=.04
                if cross:delta+=.07 if not relaxed else .04
                if not cross and abs(old-new)>.45:delta+=.04
                if support>.4 and votes>=2:delta-=.045
                evidence.append(dict(name=name,content=content,votes=int(votes),delta=delta))
            return values,evidence
        def adjusted(base,ev):
            return min(.99,max(.48,base+ev["delta"]))

        levels=[]
        for depth in range(max(map(len,paths))):
            peers=list(dict.fromkeys(p[min(depth,len(p)-1)] for p in paths))
            if depth and not any(len(p)>depth+1 for p in paths):break
            levels.append(peers)
        def best(values):
            i=max(range(len(values)),key=values.__getitem__)
            return i,values[i],values[i]-max((v for j,v in enumerate(values) if i!=j),default=0.)
        out=[]
        for k in map(str,query_ids):
            q=encode(k)
            scores,ev=ranking(refs,q)
            top,s,margin=best(scores)
            chosen=ev[top]
            if not q[3]:s=0.
            target=cols[top]
            broad=len(paths[top])==1
            threshold=adjusted(wide if broad and len(cols)>1 else fine,chosen)
            accepted=s>=threshold and margin>=lead and not (broad and len(levels[0])<len(cols))
            diagnostics=[]
            if not accepted and q[3]:
                for peers in reversed(levels):
                    for cid in peers:
                        if cid not in pooled_refs:
                            pooled_refs[cid]=references(cid,list(pooled[cid]))
                    values,info=ranking([pooled_refs[c] for c in peers],q)
                    i,value,gap=best(values)
                    cid=peers[i]
                    limit=adjusted(wide if len(peers)>1 else fine,info[i])
                    # A carried leaf is a competitor, never a shortcut to a lower threshold.
                    if cid not in levels[0] and not any(cid in path[:-1] for path in paths):
                        continue
                    reason=("样本不足" if len(pooled[cid])<2 else
                            "分数不足" if value<limit else
                            "领先不足" if gap<wide_lead else "达标")
                    diagnostics.append(dict(id=cid,score=value,gap=gap,limit=limit,reason=reason,evidence=info[i]))
                    if reason=="达标":
                        target,s,margin,threshold=by_id[cid],value,gap,limit
                        chosen=info[i]
                        broad=accepted=True
                        break
            out.append(dict(ok=True,query_id=k,assigned=bool(accepted),action='assign' if accepted else 'root',
                diagnostics=diagnostics,evidence=chosen,s_gate=s,tau=threshold,auto_allowed=bool(accepted),margin=margin,top_collection=target,broad=broad))
        return out





