import re,unicodedata
from collections import Counter
pattern=re.compile(r'[\u3400-\u9fff]+|[^\W_]+')
stop=set('the is on and in a or an to of from for with using by as at this are was were it we that which these has be have into their such its not can when between been than through out new study our results based analysis effects effect method two also used all show found no more different other but there both under they during than first may each most many important after high data model studies'.split())
def terms(s):
    words=[]
    for t in pattern.findall(unicodedata.normalize('NFKC',s).casefold()):
        if '\u3400'<=t[0]<='\u9fff':
            words.extend(t)
            words.extend(t[i:i+2] for i in range(len(t)-1))
        elif 2<len(t)<40 and not t.isdigit() and t not in stop:
            words.append(t[:-1] if len(t)>4 and t.endswith('s') and not t.endswith(('ss','is','us')) else t)
    return words

def counts(title,abstract):
    a=terms((title or '')[:800]);b=terms((abstract or '')[:1600])[:200]
    c=Counter(a)
    return Counter({k:v*3 for k,v in c.items()})+Counter(b)

