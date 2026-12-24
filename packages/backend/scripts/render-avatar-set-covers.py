"""Generate Store card and option pictures from the prepared pilot GLBs."""
from pathlib import Path
import bpy
import hashlib
import json
import sys
from mathutils import Vector

root=Path(sys.argv[-1]).resolve()
manifest=root/"avatar-sets.json"
catalogue=json.loads(manifest.read_text())
for item in catalogue["items"]:
    pictures=item["pictures"]
    for option in item["options"]:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        scene=bpy.context.scene
        bpy.ops.import_scene.gltf(filepath=str(root/option["file"]))
        for obj in scene.objects:
            obj.animation_data_clear()
        bpy.context.view_layer.update()
        points=[obj.matrix_world @ Vector(corner) for obj in scene.objects if obj.type=="MESH" for corner in obj.bound_box]
        low=Vector(tuple(min(v[i] for v in points) for i in range(3)))
        high=Vector(tuple(max(v[i] for v in points) for i in range(3)))
        center=(low+high)*.5
        height=high.z-low.z
        camera_data=bpy.data.cameras.new("Front")
        camera=bpy.data.objects.new("Front",camera_data)
        scene.collection.objects.link(camera)
        scene.camera=camera
        camera_data.type="ORTHO"
        camera_data.ortho_scale=height*1.22
        camera.location=center+Vector((0,-5,0))*height
        camera.rotation_euler=(center-camera.location).to_track_quat("-Z","Y").to_euler()
        for direction,power,size in [((-3,-4,5),230,3),((3,-2,2),105,4),((0,3,4),160,2)]:
            data=bpy.data.lights.new("Softbox","AREA")
            data.energy=power*height**2
            data.shape="DISK"
            data.size=size*height
            light=bpy.data.objects.new("Softbox",data)
            scene.collection.objects.link(light)
            light.location=center+Vector(direction)*height*.7
            light.rotation_euler=(center-light.location).to_track_quat("-Z","Y").to_euler()
        scene.world=bpy.data.worlds.new("World")
        scene.world.color=(.25,.25,.25)
        scene.render.engine="BLENDER_EEVEE"
        scene.eevee.taa_render_samples=16
        scene.render.film_transparent=True
        scene.render.resolution_x=scene.render.resolution_y=480
        scene.render.image_settings.color_mode="RGBA"
        scene.view_settings.view_transform="Standard"
        key=option["id"]
        rel=f'{item["id"]}/pictures/{key}.png'
        file=root/rel
        file.parent.mkdir(exist_ok=True)
        scene.render.filepath=str(file)
        bpy.ops.render.render(write_still=True)
        image=file.read_bytes()
        pictures[key]=dict(file=rel,size=len(image),sha256=hashlib.sha256(image).hexdigest())
    for character in item["characters"]:
        default=next(option["id"] for option in item["options"] if option["character"]==character["id"])
        character["thumb"]=default
    item["cover"]=item["characters"][0]["thumb"]
    (root/item["id"]/"LICENSE.md").write_text(
        f'# Attribution and license\n\nOriginal designer: {item["maker"]}.\n\n'
        f'Source: {item["source"]["url"]}\n\nLicense: [CC0 1.0 Universal](https://creativecommons.org/publicdomain/zero/1.0/).\n\n'
        'Publisher: Girru.\n\n## Changes\n\n'
        + ('Source GLB motion tracks were embedded into each body variant, and the original PNG skin was embedded per option. '
           if item["maker"]=="Kenney" else
           'Blender sources were exported to GLB with Blender 5.2.2. Skin material colors were adjusted for the preview. ')
        + 'Joint names and hierarchy were standardized using the Blender 5.2.2 Python toolchain. '
          'Public option identifiers and filenames were assigned for the Store.\n')
manifest.write_text(json.dumps(catalogue,indent=2)+"\n")
