// State machines written out: a thing that goes through stages is always in exactly one state, a state carries only the
// data that exists in it, and it moves only along the moves its table allows (states.ts). A move that is not in the
// table is refused and reported, so work that finishes late cannot put an old state back.
export type State = { readonly kind: string };
/** From each state, the ones that may follow. */
export type Moves<S extends State> = { readonly [K in S['kind']]: readonly S['kind'][] };

export class Machine<S extends State> {
  readonly name: string;
  private readonly moves: Moves<S>;
  private now: S;
  private readonly subs = new Set<() => void>();

  constructor(name: string, moves: Moves<S>, first: S) {
    this.name = name;
    this.moves = moves;
    this.now = first;
  }
  get state(): S { return this.now; }
  can(kind: S['kind']): boolean { return this.moves[this.now.kind as S['kind']].includes(kind); }
  /** Moves on. False, with everything as it was, when the table does not allow it. */
  to = (next: S): boolean => {
    if (!this.can(next.kind)) {
      console.error(`${this.name}: no way from "${this.now.kind}" to "${next.kind}"`);
      return false;
    }
    this.now = next;
    this.subs.forEach((f) => f());
    return true;
  };
  subscribe = (f: () => void): (() => void) => { this.subs.add(f); return () => { this.subs.delete(f); }; };
}
