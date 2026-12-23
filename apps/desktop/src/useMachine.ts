import { useState, useSyncExternalStore } from 'react';
import { Machine, type Moves, type State } from './machine';

/** A state machine of one component, which renders again on every move. */
export function useMachine<S extends State>(name: string, moves: Moves<S>, first: S | (() => S)): Machine<S> {
  const [m] = useState(() => new Machine<S>(name, moves, typeof first === 'function' ? first() : first));
  useSyncExternalStore(m.subscribe, () => m.state);
  return m;
}
