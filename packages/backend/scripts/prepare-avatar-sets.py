"""Run with Blender's Python: blender -b --python this.py -- MODELS SKINS OUT."""
import bisect
import hashlib
import json
import math
from pathlib import Path
import struct
import sys
from mathutils import Matrix, Quaternion, Vector

MODELS, SKINS, OUT = map(Path, sys.argv[sys.argv.index("--") + 1:])
SIDES = {"L": "Left", "R": "Right"}
LIMBS = {"Shoulder": "Shoulder", "UpperArm": "Arm", "LowerArm": "ForeArm",
         "Fist": "Hand", "UpperLeg": "UpLeg", "LowerLeg": "Leg", "Foot": "Foot"}
REQUIRED = {"Hips", "Spine", "Spine1", "Spine2", "Neck", "Head"} | {
    side + limb for side in SIDES.values() for limb in LIMBS.values()
}

def unpack(path):
    raw = path.read_bytes()
    size = struct.unpack_from("<I", raw, 12)[0]
    return json.loads(raw[20:20+size]), bytearray(raw[28+size:])

def write(path, doc, buf):
    doc["buffers"][0]["byteLength"] = len(buf)
    enc = json.dumps(doc, separators=(",", ":")).encode()
    enc += b" " * (-len(enc) % 4)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(struct.pack("<4sIIII", b"glTF", 2, 28+len(buf)+len(enc), len(enc), 0x4e4f534a)
                     + enc + struct.pack("<II", len(buf), 0x004e4942) + buf)

def view(doc, buf, data):
    index = len(doc["bufferViews"])
    doc["bufferViews"].append({"buffer": 0, "byteOffset": len(buf), "byteLength": len(data)})
    buf.extend(data)
    buf.extend(b"\0" * (-len(buf) % 4))
    return index

def write_accessor(doc, buf, rows, kind):
    fmt = {"SCALAR":1, "VEC3":3, "VEC4":4, "MAT4":16}[kind]
    index = len(doc["accessors"])
    item = {"bufferView": view(doc, buf, b"".join(struct.pack(f"<{fmt}f", *r) for r in rows)),
            "componentType":5126, "count":len(rows), "type":kind}
    if kind == "SCALAR":
        item.update(min=list(rows[0]), max=list(rows[-1]))
    doc["accessors"].append(item)
    return index

def read_accessor(doc, buf, index):
    acc = doc["accessors"][index]
    item = doc["bufferViews"][acc["bufferView"]]
    width = {"SCALAR":1, "VEC3":3, "VEC4":4, "MAT4":16}[acc["type"]]
    offset = item.get("byteOffset",0)+acc.get("byteOffset",0)
    assert acc["componentType"] == 5126 and "sparse" not in acc
    return [struct.unpack_from(f"<{width}f",buf,offset+i*item.get("byteStride",4*width))
            for i in range(acc["count"])]

def trs(node):
    if "matrix" in node:
        return Matrix([node["matrix"][i::4] for i in range(4)])
    t = node.get("translation",(0,0,0))
    x,y,z,w = node.get("rotation",(0,0,0,1))
    return Matrix.LocRotScale(Vector(t),Quaternion((w,x,y,z)),Vector(node.get("scale",(1,1,1))))

def components(matrix):
    t,q,s = matrix.decompose()
    return tuple(t), (q.x,q.y,q.z,q.w), tuple(s)

def convert(doc, buf, kenney):
    nodes=doc["nodes"]
    assert len(doc["skins"]) == 1
    skin=doc["skins"][0]
    joints=skin["joints"]
    aliases={"Chest":"Spine1","UpperChest":"Spine2"} if kenney else {"Abdomen":"Spine","Torso":"Spine1",**{
        limb+"."+short: long+name for short,long in SIDES.items() for limb,name in LIMBS.items()}}
    for i in joints:
        node=nodes[i]
        node["name"]=aliases.get(node["name"],node["name"])
    names={nodes[i]["name"]:i for i in joints}
    hips=names["Hips"]
    old_parent={c:i for i,n in enumerate(nodes) for c in n.get("children",[])}
    parent=dict(old_parent)
    if not kenney:
        # Keep the guides and their weights. Move animated limbs into a real Hips hierarchy.
        armature=old_parent[names["Bone"]]
        parent.update({hips:armature,names["Bone"]:hips,
                       names["LeftUpLeg"]:hips,names["RightUpLeg"]:hips,
                       names["LeftFoot"]:names["LeftLeg"],names["RightFoot"]:names["RightLeg"]})
    changed={i for i in parent if parent[i] != old_parent[i]}

    def world(index, local, memo):
        if index not in memo:
            memo[index] = world(old_parent[index],local,memo) @ local[index] if index in old_parent else local[index]
        return memo[index]

    rest=[trs(n) for n in nodes]
    for clip in doc.get("animations",[]) if changed else []:
        channels={}
        for channel in clip["channels"]:
            key=channel["target"]
            sampler=clip["samplers"][channel["sampler"]]
            assert sampler.get("interpolation","LINEAR") in ("LINEAR","STEP")
            channels[key["node"],key["path"]]=(sampler.get("interpolation","LINEAR"),
                [r[0] for r in read_accessor(doc,buf,sampler["input"])],
                read_accessor(doc,buf,sampler["output"]))
        times=sorted({t for _,keys,_ in channels.values() for t in keys})
        # Keep original keys and sample the in-between transformations created by reparenting.
        times=sorted(set(times)|{i/30 for i in range(math.ceil(times[0]*30),math.floor(times[-1]*30)+1)})
        animated={i:components(rest[i]) for i,_ in channels}
        output={i:[[],[],[]] for i in changed}
        for t in times:
            local=list(rest)
            for i,defaults in animated.items():
                values=list(defaults)
                for component,key in enumerate(("translation","rotation","scale")):
                    track=channels.get((i,key))
                    if not track:
                        continue
                    interpolation,keys,rows=track
                    a=max(0,bisect.bisect_right(keys,t)-1)
                    b=min(a+1,len(keys)-1)
                    u=0 if a==b or t<=keys[a] or interpolation=="STEP" else (t-keys[a])/(keys[b]-keys[a])
                    if component==1 and u:
                        def quaternion(q):
                            return Quaternion((q[3],*q[:3]))
                        q=quaternion(rows[a]).slerp(quaternion(rows[b]),u)
                        values[component]=(q.x,q.y,q.z,q.w)
                    else:
                        values[component]=tuple(x+(y-x)*u for x,y in zip(rows[a],rows[b]))
                pos,(x,y,z,w),scale=values
                local[i]=Matrix.LocRotScale(Vector(pos),Quaternion((w,x,y,z)),Vector(scale))
            memo={}
            for i in sorted(changed):
                relative=world(parent[i],local,memo).inverted() @ world(i,local,memo)
                for k,row in enumerate(components(relative)):
                    stream=output[i][k]
                    if k==1 and stream and sum(a*b for a,b in zip(stream[-1],row))<0:
                        row=tuple(-x for x in row)
                    stream.append(row)
        retained=[c for c in clip["channels"] if c["target"]["node"] not in changed]
        clip["channels"]=retained
        time_accessor=write_accessor(doc,buf,[(t,) for t in times],"SCALAR")
        for i,rows in output.items():
            for kind,key,values in zip(("VEC3","VEC4","VEC3"),("translation","rotation","scale"),rows):
                clip["channels"].append({"sampler":len(clip["samplers"]),"target":{"node":i,"path":key}})
                clip["samplers"].append({"input":time_accessor,"output":write_accessor(doc,buf,values,kind)})
    memo={}
    for i in sorted(changed):
        local=world(parent[i],rest,memo).inverted() @ world(i,rest,memo)
        nodes[i].pop("matrix",None)
        for key,value in zip(("translation","rotation","scale"),components(local)):
            nodes[i][key]=value
    for i in sorted(changed):
        nodes[old_parent[i]]["children"].remove(i)
    for i in sorted(changed):
        nodes[parent[i]].setdefault("children",[]).append(i)
    if "Spine2" not in names:
        chest=names["Spine1"]
        index=len(nodes)
        nodes.append({"name":"Spine2","children":nodes[chest].get("children",[])})
        nodes[chest]["children"]=[index]
        bind=read_accessor(doc,buf,skin["inverseBindMatrices"])
        bind.append(bind[joints.index(chest)])
        skin["inverseBindMatrices"]=write_accessor(doc,buf,bind,"MAT4")
        joints.append(index)
    skin["skeleton"]=hips
    assert len(joints)<=128 and REQUIRED <= {nodes[i]["name"] for i in joints}

def add_skin(doc, buf, path):
    png=path.read_bytes()
    doc["images"]=[{"bufferView":view(doc,buf,png),"mimeType":"image/png","name":path.stem}]
    doc["textures"]=[{"source":0,"sampler":0}]
    doc["samplers"]=[{"magFilter":9728,"minFilter":9729}]
    for material in doc["materials"]:
        material["pbrMetallicRoughness"]={"baseColorTexture":{"index":0},"metallicFactor":0,"roughnessFactor":.85}
    for mesh in doc["meshes"]:
        for primitive in mesh["primitives"]:
            primitive["attributes"].pop("COLOR_0",None)

SETS=[
 ("kenney-protagonists","Kenney Protagonists","Kenney","https://kenney.nl/assets/animated-characters-protagonists",
  ["small","medium","large","feminine"]),
 ("quaternius-characters","Quaternius Characters","Quaternius","https://opengameart.org/content/animated-characters-pack",
  ["worker-male","worker-female","casual-male","casual-female","doctor-male-young","doctor-female-young"]),
]
STYLES={"adventurer":"Adventurer","criminal-masculine":"Criminal","cyborg-feminine":"Cyborg",
        "skater-feminine":"Skater (feminine)","skater-masculine":"Skater (masculine)"}
SKIN_COLORS=[(.33,.16,.087),(.55,.29,.17),(.61,.35,.23),(.41,.21,.115),(.48,.255,.145),(.64,.39,.255)]
items=[]
for set_id,name,maker,url,characters in SETS:
    options=[]
    refs=[]
    kenney=maker=="Kenney"
    for number,character in enumerate(characters):
        refs.append(dict(id=character,name=character.replace("-"," ").title(),thumb=character,styles=[
            dict(id=style,name=label,thumb=character+"-"+style) for style,label in STYLES.items()
        ] if kenney else []))
        for style in STYLES if kenney else [None]:
            option=character+"-"+style if style else character
            file=("kenney-character-" if kenney else "quaternius-")+character+".glb"
            doc,buf=unpack(MODELS/file)
            convert(doc,buf,kenney)
            if kenney:
                add_skin(doc,buf,SKINS/(style+".png"))
            else:
                material=next(m for m in doc["materials"] if m["name"]=="Skin")
                material.setdefault("pbrMetallicRoughness",{})["baseColorFactor"]=[*SKIN_COLORS[number],1]
            rel=f"{set_id}/options/{option}.glb"
            model=OUT/rel
            write(model,doc,buf)
            data=model.read_bytes()
            clips=[clip["name"] for clip in doc["animations"]]
            moves={name:next(clip for clip in clips if clip.lower()==name) for name in ("idle","walk","run")}
            options.append(dict(id=option,character=character,style=style,file=rel,
                size=len(data),sha256=hashlib.sha256(data).hexdigest(),clips=clips,moves=moves))
    items.append(dict(id=set_id,kind="avatar",type="3d-set",name=name,
        summary="Animated 3D characters with body motions. No facial expressions or lip sync.",
        version="1.0.0",updated="2026-12-11",owner=dict(id="girru",name="Girru"),maker=maker,
        license="CC0-1.0",source=dict(designer=maker,url=url,license="CC0-1.0"),cover="cover",
        abilities=dict(bodyMoves=True,expressions=False,mouth=False),characters=refs,options=options,pictures={}))
(OUT/"avatar-sets.json").write_text(json.dumps(dict(schema=1,items=items),indent=2)+"\n")
