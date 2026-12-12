"""Extract the pinned, MIT-licensed Stella implementation and editor assets."""
import argparse
import hashlib
from pathlib import Path, PurePosixPath
import tarfile
import urllib.request

HERE = Path(__file__).resolve().parents[1]
COMMIT = '313051f622fefa8512c21ce1c7d1a4adfbaddd2c'
DIGEST = '6b8d57d3e3ff187cea0d062e32738bd51a8c64aea03beb6a3341af6a2612681f'
URL = 'https://codeload.github.com/aabounegm/stella-experiment/tar.gz/' + COMMIT
FIXED = {'LICENSE', 'langium-config.json', 'language-configuration.json', 'snippets/snippets.json', 'src/utils.ts'}


def prepare(archive):
    if len(archive) > 4_000_000 or hashlib.sha256(archive).hexdigest() != DIGEST:
        raise ValueError('Stella source archive checksum mismatch')
    import io
    root = HERE/'.tmp/upstream'
    root.mkdir(parents=True, exist_ok=True)
    with tarfile.open(fileobj=io.BytesIO(archive), mode='r:gz') as tar:
        for item in tar:
            path = PurePosixPath(item.name)
            if path.is_absolute() or '..' in path.parts or path.parts[0] != 'stella-experiment-' + COMMIT:
                raise ValueError('Unexpected upstream archive path')
            relative = PurePosixPath(*path.parts[1:])
            if not item.isfile() or (str(relative) not in FIXED and relative.parts[:2] != ('src','language')):
                continue
            dest = root/relative
            dest.parent.mkdir(parents=True, exist_ok=True)
            source = tar.extractfile(item).read()
            if str(relative) == 'src/language/stella-module.ts':
                # The upstream module only installs core services. Add the editor's
                # definition and reference providers to the Stella scope resolver.
                anchor = b'    lsp: {\n'
                if source.count(anchor) != 1:
                    raise ValueError('Unknown Stella service declaration')
                source = (b'import { DefaultDefinitionProvider, DefaultReferencesProvider } from "langium/lsp";\n' +
                          source.replace(anchor, anchor + b'      DefinitionProvider: s => new DefaultDefinitionProvider(s),\n'
                                         b'      ReferencesProvider: s => new DefaultReferencesProvider(s),\n'))
            elif str(relative) == 'src/language/type-system/stella-type-checker.ts':
                source = teach_primitives(source)
            dest.write_bytes(source)


def teach_primitives(source):
    # Register the natural-number operations with the existing Typir checker.
    patches = (
        (b'  IsZero,\n', b'  IsZero,\n  Pred,\n'),
        (b'      languageKey: IsZero.$type,\n      inputArguments: (node) => [node.n],\n    });',
         b'      languageKey: IsZero.$type,\n      inputArguments: (node) => [node.n],\n    }).finish();\n\n'
         b'    typir.factory.Functions.create({\n'
         b'      functionName: "Nat::pred",\n'
         b'      inputParameters: [{ name: "n", type: typeNat }],\n'
         b'      outputParameter: { name: NO_PARAMETER_NAME, type: typeNat },\n'
         b'    }).inferenceRuleForCalls<Pred>({\n'
         b'      languageKey: Pred.$type,\n'
         b'      inputArguments: (node) => [node.n],\n'
         b'    }).finish();'),
        (b'      ParamDecl: (node) => node.paramType,',
         b'      ParamDecl: (node) => node.paramType,\n'
         b'      ParenthesisedExpr: (node) => node.expr ?? InferenceRuleNotApplicable,'),
    )
    for before, after in patches:
        if source.count(before) != 1:
            raise ValueError('Unexpected Stella primitive inference declarations')
        source = source.replace(before, after)
    return source


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--archive', type=Path)
    args = parser.parse_args()
    if args.archive:
        prepare(args.archive.read_bytes())
    else:
        with urllib.request.urlopen(URL, timeout=35) as response:
            prepare(response.read(4_000_001))
