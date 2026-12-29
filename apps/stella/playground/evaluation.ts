import { isDeclFun, isVar, type DeclFun, type Expr, type ParamDecl, type Program } from '../.tmp/upstream/src/language/generated/ast.js';

type Value = boolean | number;
const maximumSteps = 300;
const maximumDepth = 40;

export function evaluate(program: Program, input: Value | Value[]): Value {
  const main = program.decls.find(decl => isDeclFun(decl) && decl.name === 'main');
  const inputs = Array.isArray(input) ? input : [input];
  if (!isDeclFun(main) || main.paramDecls.length !== inputs.length) {
    throw new Error('Проверь объявление main. Число параметров должно совпадать с числом входов в задаче.');
  }
  let remaining = maximumSteps;

  function natural(value: Value) {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > 1_000_000) {
      throw new Error('Ожидалось натуральное число от 0 до 1 000 000.');
    }
    return value;
  }

  function run(declaration: DeclFun, args: Value[], depth: number) {
    if (declaration.paramDecls.length !== args.length || declaration.localDecls.length !== 0) {
      throw new Error('Для задач подходят функции верхнего уровня с указанными параметрами.');
    }
    const environment = new Map(declaration.paramDecls.map((param, index) => [param, args[index]]));
    return visit(declaration.returnExpr, environment, depth);
  }

  function visit(expression: Expr, environment: Map<ParamDecl, Value>, depth: number): Value {
    if (--remaining < 0 || depth > maximumDepth) {
      throw new Error('Вычисление остановлено. Проверь глубину рекурсии и аргументы.');
    }
    const next = (child: Expr) => visit(child, environment, depth + 1);
    switch (expression.$type) {
      case 'ConstInt': return natural(expression.n);
      case 'ConstTrue': return true;
      case 'ConstFalse': return false;
      case 'ParenthesisedExpr': return next(expression.expr);
      case 'Succ': return natural(natural(next(expression.n)) + 1);
      case 'Pred': return Math.max(0, natural(next(expression.n)) - 1);
      case 'IsZero': return natural(next(expression.n)) === 0;
      case 'If': {
        const condition = next(expression.condition);
        if (typeof condition !== 'boolean') throw new Error('Условие if должно иметь тип Bool.');
        return next(condition ? expression.thenExpr : expression.elseExpr);
      }
      case 'Var': {
        const target = expression.ref.ref;
        const value = target?.$type === 'ParamDecl' ? environment.get(target) : undefined;
        if (value === undefined) throw new Error('Здесь ожидался параметр текущей функции.');
        return value;
      }
      case 'Application': {
        const target = isVar(expression.fun) ? expression.fun.ref.ref : undefined;
        if (!isDeclFun(target) || !program.decls.includes(target)) {
          throw new Error('Проверка задач поддерживает вызовы именованных функций из этого файла.');
        }
        return run(target, expression.args.map(next), depth + 1);
      }
      default: throw new Error('Эта конструкция выходит за набор операций практикума.');
    }
  }

  return run(main, inputs, 0);
}
