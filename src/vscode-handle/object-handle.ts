import type * as vscode from "vscode";
import type { Disposable, EventEmitter } from "vscode";

import type { VSCodeEvaluator } from "./evaluator";

export type VSCode = typeof vscode;

export type VSCodeFunctionOn<On, Argument2, R> = (
  on: On,
  argument2: Unboxed<Argument2>,
) => R | Thenable<R>;

export type VSCodeHandle<T> =
  T extends EventEmitter<infer R> ? EventEmitterHandle<R> : ObjectHandle<T>;

interface ReleaseOptions {
  dispose?: boolean;
}

type Unboxed<Argument> =
  Argument extends ObjectHandle<infer T>
    ? T
    : Argument extends [infer A0]
      ? [Unboxed<A0>]
      : Argument extends [infer A0, infer A1]
        ? [Unboxed<A0>, Unboxed<A1>]
        : Argument extends [infer A0, infer A1, infer A2]
          ? [Unboxed<A0>, Unboxed<A1>, Unboxed<A2>]
          : Argument extends [infer A0, infer A1, infer A2, infer A3]
            ? [Unboxed<A0>, Unboxed<A1>, Unboxed<A2>, Unboxed<A3>]
            : Argument extends (infer T)[]
              ? Unboxed<T>[]
              : Argument extends object
                ? { [Key in keyof Argument]: Unboxed<Argument[Key]> }
                : Argument;

export class ObjectHandle<T = VSCode> {
  readonly objectId: number;

  protected _evaluator: VSCodeEvaluator;

  private _released = false;

  constructor(objectId: number, evaluator: VSCodeEvaluator) {
    this.objectId = objectId;
    this._evaluator = evaluator;
  }

  evaluate<R>(vscodeFunction: VSCodeFunctionOn<T, void, R>): Promise<R>;
  evaluate<R, Argument>(
    vscodeFunction: VSCodeFunctionOn<T, Argument, R>,
    argument: Argument,
  ): Promise<R>;
  evaluate<R, Argument>(
    vscodeFunction: VSCodeFunctionOn<T, Argument, R>,
    argument?: Argument,
  ): Promise<R> {
    if (this._released) throw new Error(`Handle is released`);
    return this._evaluator.evaluate(
      this.objectId,
      false,
      vscodeFunction,
      argument,
    );
  }

  evaluateHandle<R>(
    vscodeFunction: VSCodeFunctionOn<T, void, R>,
  ): Promise<VSCodeHandle<R>>;
  evaluateHandle<R, Argument>(
    vscodeFunction: VSCodeFunctionOn<T, Argument, R>,
    argument: Argument,
  ): Promise<VSCodeHandle<R>>;
  evaluateHandle<R, Argument>(
    vscodeFunction: VSCodeFunctionOn<T, Argument, R>,
    argument?: Argument,
  ): Promise<VSCodeHandle<R>> {
    if (this._released) throw new Error(`Handle is released`);
    return this._evaluator.evaluate(
      this.objectId,
      true,
      vscodeFunction,
      argument,
    );
  }

  release(
    options?: T extends Disposable ? { dispose: boolean } : object,
  ): Promise<void>;
  async release(options?: ReleaseOptions) {
    this._released = true;
    await this._evaluator.release(this.objectId, options);
  }
}

export class EventEmitterHandle<R> extends ObjectHandle<EventEmitter<R>> {
  async addListener(e: (event: R) => unknown) {
    await this._evaluator.addListener(this.objectId, e);
  }

  async removeListener(e: (event: R) => unknown) {
    await this._evaluator.removeListener(this.objectId, e);
  }
}
