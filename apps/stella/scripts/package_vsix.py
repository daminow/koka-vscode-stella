"""Pack the self-contained desktop extension into a deterministic VSIX."""
import argparse
import hashlib
import json
from pathlib import Path
from xml.etree import ElementTree as ET
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1]
META = json.loads((ROOT / "package.json").read_text())
FILES = ["dist/extension.cjs", "dist/server.cjs", "dist/reference-0.1.3.cjs", "dist/build.json",
         "assets/stella.tmLanguage.json", "assets/snippets.json", "assets/language-configuration.json",
         "assets/learn/README.md", "assets/learn/01-first.md", "assets/learn/02-return-type.md",
         "assets/learn/03-names.md", "assets/learn/errors.md",
         "assets/learn/lessons/01-first.stella", "assets/learn/lessons/02-return-type.stella",
         "assets/learn/lessons/03-names.stella", "assets/Stella-LICENSE.txt", "assets/Reference-Stella-LICENSE.txt", "assets/ThirdPartyNotices.txt", "README.md"]

def xml(element):
    return ET.tostring(element, encoding="utf-8", xml_declaration=True)

def manifests(manifest=META, extra_types=None):
    vsix = ET.Element("PackageManifest", Version="2.0.0", xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011")
    meta = ET.SubElement(vsix, "Metadata")
    ET.SubElement(meta, "Identity", Id=manifest["name"], Version=manifest["version"], Language="en-US", Publisher=manifest["publisher"])
    ET.SubElement(meta, "DisplayName").text = manifest["displayName"]
    ET.SubElement(meta, "Description").text = manifest["description"]
    props = ET.SubElement(meta, "Properties")
    ET.SubElement(props, "Property", Id="Microsoft.VisualStudio.Code.Engine", Value=manifest["engines"]["vscode"])
    ET.SubElement(ET.SubElement(vsix, "Installation"), "InstallationTarget", Id="Microsoft.VisualStudio.Code")
    ET.SubElement(vsix, "Dependencies")
    assets = ET.SubElement(vsix, "Assets")
    for kind, name in [("Microsoft.VisualStudio.Code.Manifest", "package.json"),
                       ("Microsoft.VisualStudio.Services.Content.Details", "README.md")]:
        ET.SubElement(assets, "Asset", Type=kind, Path="extension/" + name, Addressable="true")
    types = ET.Element("Types", xmlns="http://schemas.openxmlformats.org/package/2006/content-types")
    for suffix, mime in {"vsixmanifest":"text/xml", "json":"application/json", "cjs":"text/javascript",
                         "mjs":"text/javascript", "md":"text/markdown", "txt":"text/plain", "stella":"text/plain", **(extra_types or {})}.items():
        ET.SubElement(types, "Default", Extension=suffix, ContentType=mime)
    return {"extension.vsixmanifest":xml(vsix), "[Content_Types].xml":xml(types)}

def write_vsix(target, entries):
    with ZipFile(target.with_suffix(".tmp"), "w") as archive:
        for name, data in sorted(entries.items()):
            entry = ZipInfo(name)
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, data, compress_type=ZIP_DEFLATED, compresslevel=9)
    target.with_suffix(".tmp").replace(target)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=ROOT.parents[1] / "outputs" / "release")
    directory = parser.parse_args().out
    directory.mkdir(exist_ok=True, parents=True)
    package = {key:value for key, value in META.items() if key not in ("private", "scripts", "devDependencies")}
    entries = manifests()
    entries["extension/package.json"] = (json.dumps(package, indent=2) + "\n").encode()
    generation = (ROOT / ".tmp/current-generation").resolve(strict=True)
    modules = json.loads((generation / "dist/build.json").read_text())["modules"]
    if "outline.mjs" not in modules or any(Path(n).name != n or not n.endswith('.mjs') for n in modules):
        raise ValueError("Invalid Koka runtime manifest")
    learning_root = ROOT.parents[1] / "docs/ru/stella"
    for file in FILES + ["dist/koka/" + n for n in modules]:
        if file.startswith("assets/learn/"):
            source = learning_root / file.removeprefix("assets/learn/")
        else:
            source = (ROOT if file == "README.md" else generation) / file
        entries["extension/" + file] = source.read_bytes()
    target = directory / (META["name"] + "-" + META["version"] + ".vsix")
    write_vsix(target, entries)
    print(target.name, hashlib.sha256(target.read_bytes()).hexdigest())
