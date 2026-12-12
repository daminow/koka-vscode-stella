import { AstUtils, type AstNode, type ValidationAcceptor } from 'langium';
import { isType } from 'typir';
import { isDeclFun, isIf, isProgram, isVar, type If } from '../.tmp/upstream/src/language/generated/ast.js';
import type { StellaServices } from '../.tmp/upstream/src/language/stella-module.js';

export function addTeachingChecks(services: StellaServices) {
  const {Inference} = services.typir;
  const primitiveExtensions = new Set(['#multiparameter-functions', '#predecessor', '#natural-literals']);
  const infer = Inference.inferType.bind(Inference);
  const conflictingReturns = new WeakMap<object, Set<string>>();

  function supportsPrimitiveChecks(node: AstNode) {
    const program = AstUtils.getContainerOfType(node, isProgram);
    return program?.extensions.every(extension =>
      extension.extensionNames.every(name => primitiveExtensions.has(name))) === true;
  }
  function primitive(node: AstNode | undefined) {
    const type = node && Inference.inferType(node);
    if (!isType(type)) return undefined;
    const name = type.getName();
    return name === 'Nat' || name === 'Bool' ? {type, name} : undefined;
  }
  function branches(node: If) {
    if (!supportsPrimitiveChecks(node)) return undefined;
    const first = primitive(node.thenExpr);
    const second = primitive(node.elseExpr);
    return first && second ? {first, second} : undefined;
  }

  Inference.inferType = node => {
    if (isIf(node)) {
      const pair = branches(node);
      if (pair && pair.first.name === pair.second.name) return pair.first.type;
    }
    return infer(node);
  };

  function argument(node: AstNode, expected: string | undefined, name: string, accept: ValidationAcceptor) {
    if (!supportsPrimitiveChecks(node)) return;
    const actual = primitive(node);
    if (actual && expected && actual.name !== expected) {
      accept('error', `${name} expects ${expected} here, but the argument has type ${actual.name}. Check its parameter type.`,
        {node, code: 'STELLA_ARGUMENT_TYPE'});
    }
  }

  services.validation.ValidationRegistry.register({
    Succ(node, accept) { if (node.n) argument(node.n, 'Nat', 'succ', accept); },
    Pred(node, accept) { if (node.n) argument(node.n, 'Nat', 'Nat::pred', accept); },
    IsZero(node, accept) { if (node.n) argument(node.n, 'Nat', 'Nat::iszero', accept); },
    Application(node, accept) {
      const declaration = isVar(node.fun) ? node.fun.ref.ref : undefined;
      if (!isDeclFun(declaration) || declaration.paramDecls.length !== node.args.length) return;
      for (const [index, value] of node.args.entries()) {
        argument(value, primitive(declaration.paramDecls[index]?.paramType)?.name, declaration.name, accept);
      }
    },
    If(node, accept) {
      if (node.condition) argument(node.condition, 'Bool', 'The if condition', accept);
      const pair = branches(node);
      if (!pair || pair.first.name === pair.second.name) return;
      accept('error', `The then branch has type ${pair.first.name}, and the else branch has type ${pair.second.name}. In Stella Core both branches need the same type.`,
        {node: node.elseExpr, code: 'STELLA_BRANCH_TYPES'});
      if (isDeclFun(node.$container) && node.$container.returnExpr === node && node.$cstNode) {
        const document = AstUtils.getDocument(node);
        let ranges = conflictingReturns.get(document);
        if (!ranges) conflictingReturns.set(document, ranges = new Set());
        ranges.add(JSON.stringify(node.$cstNode.range));
      }
    },
  });
  return conflictingReturns;
}
