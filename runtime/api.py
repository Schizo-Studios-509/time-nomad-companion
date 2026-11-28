import os, sqlite3, uuid
from pathlib import Path
from typing import Literal, Any
from pydantic import BaseModel, Field, ConfigDict
from fastapi import FastAPI, HTTPException
from starlette.middleware.trustedhost import TrustedHostMiddleware
os.umask(0o077)
DB=Path(os.environ.get("TN_DB",str(Path(__file__).with_name("charts.sqlite3"))))
app=FastAPI(title="Time Nomad Companion API",version="1.0.0")
app.add_middleware(TrustedHostMiddleware,allowed_hosts=["localhost","127.0.0.1"])
ordinary="zodiac houses aspects retrograde parallels stars arabic_mansions sidereal_mansions nakshatra_mansions nakshatras".split()
primary=ordinary+["raw_aspects","fixed_stars_aspects","fixed_stars_parallels","fixed_stars_rise_set","fixed_stars_catalogue"]
profiles={"natal":primary,"chart_for_now":primary,"transits":ordinary+["raw_aspects","transiting_aspects"],"progressed":["zodiac","houses","aspects","transiting_aspects"],"synastry":["zodiac_A","zodiac_B","houses","aspects"],"synastry_composite":["zodiac","houses","aspects","parallels","stars","aspects_list","transiting_aspects","raw_transits"]}
class Config(BaseModel):
    zodiac: Literal["tropical","sidereal","unknown"]
    house_system: str
    ayanamsa: str|None=None
class Record(BaseModel):
    model_config=ConfigDict(extra="allow",allow_inf_nan=False)
    object_id: str
    source_id: str
    region: str
    raw_value: Any=None
    longitude: float|None=Field(None,ge=0,lt=360)
    latitude: float|None=Field(None,ge=-90,le=90)
    declination: float|None=Field(None,ge=-90,le=90)
    altitude: float|None=Field(None,ge=-90,le=90)
    azimuth: float|None=Field(None,ge=0,lt=360)
    ra_hours: float|None=Field(None,ge=0,lt=24)
    house: int|None=Field(None,ge=1,le=12)
class Chart(BaseModel):
    schema_version: Literal["2.1.0"]="2.1.0"
    chart_type: Literal["natal","chart_for_now","transits","progressed","synastry","synastry_composite"]
    configuration: Config
    metadata: dict[str,Any]=Field(default_factory=dict)
    references: dict[str,str]=Field(default_factory=dict)
    datasets: dict[str,list[Record]|None]
def db():
    c=sqlite3.connect(DB)
    c.execute("CREATE TABLE IF NOT EXISTS charts (id TEXT PRIMARY KEY, payload TEXT NOT NULL)")
    return c
def issues(c):
    bad=set(c.datasets)-set(profiles[c.chart_type])
    if bad: raise HTTPException(422,"Unknown profiles: "+", ".join(sorted(bad)))
    missing=[]
    if c.configuration.zodiac=="unknown": missing.append("zodiac")
    if c.configuration.zodiac=="sidereal" and not c.configuration.ayanamsa: missing.append("ayanamsa")
    if c.configuration.house_system.lower() in ("","unknown"): missing.append("house_system")
    keys={"natal":["native_id","birth_date","birth_time_accuracy","birthplace"],"chart_for_now":["date","time","location"],"progressed":["method","target_datetime"],"synastry":["native_A","native_B","mode"],"synastry_composite":["native_A","native_B","method"],"transits":[]}
    missing.extend(k for k in keys[c.chart_type] if not c.metadata.get(k))
    refs={"transits":["natal","chart_for_now"],"progressed":["natal"],"synastry":["A","B"],"synastry_composite":["A","B"]}
    with db() as conn:
        for k in refs.get(c.chart_type,[]):
            if not c.references.get(k) or not conn.execute("SELECT 1 FROM charts WHERE id=?",(c.references[k],)).fetchone(): missing.append("reference:"+k)
    return {"status":"partial" if missing else "structurally_valid","missing_fields":missing,"source_verified":False}
@app.get("/health")
def health():
    with db() as c: c.execute("SELECT 1")
    return {"status":"ok","sqlite":True}
@app.get("/version")
def version(): return {"api":"1.0.0","schema":"2.1.0"}
@app.get("/profiles")
def get_profiles(): return profiles
@app.post("/validate")
def validate(c:Chart): return issues(c)
@app.post("/imports")
def register(c:Chart):
    v=issues(c); i=str(uuid.uuid4())
    with db() as conn: conn.execute("INSERT INTO charts VALUES (?,?)",(i,c.model_dump_json()))
    return {"chart_id":i,"validation":v}
@app.get("/charts")
def charts():
    with db() as c: return [r[0] for r in c.execute("SELECT id FROM charts")]
@app.get("/charts/{chart_id}")
def chart(chart_id:str):
    with db() as c: r=c.execute("SELECT payload FROM charts WHERE id=?",(chart_id,)).fetchone()
    if not r: raise HTTPException(404,"Chart not found")
    return Chart.model_validate_json(r[0])
class Aspect(BaseModel):
    a:float=Field(ge=0,lt=360)
    b:float=Field(ge=0,lt=360)
    angle:float=Field(ge=0,le=180)
@app.post("/analysis/aspects")
def aspect(x:Aspect):
    d=abs(x.a-x.b); s=min(d,360-d)
    return {"separation":s,"orb":abs(s-x.angle)}
class Harmonic(BaseModel):
    order:int=Field(ge=1,le=360)
@app.post("/analysis/harmonics")
def harmonic(x:Harmonic):
    return {"angles":sorted({round(min(360*k/x.order,360-360*k/x.order),10) for k in range(x.order)})}
class RA(BaseModel):
    hours:float=Field(ge=0,lt=24)
@app.post("/coordinates/convert")
def convert(x:RA): return {"ra_degrees":15*x.hours}
