// What a client may be told without asking, by topic, and the scope each
// topic needs. A topic is heard only by a caller holding its scope, so a
// caller that may not call a method can't learn the same thing by
// listening. Names and checks only: no Electron, Node or React.
import {
  type LauncherTopic,
  launcherTopicNames,
} from 'offlane-core/shared/core/launcherApi';
import { mayHold, type Principal } from 'offlane-core/shared/core/principal';
import type { Scope } from 'offlane-core/shared/core/scopes';

export type Topic = LauncherTopic;

/** The scope each topic needs. */
export const topicScopes: Readonly<Record<Topic, Scope>> = Object.freeze(
  Object.fromEntries(
    launcherTopicNames.map((topic) => [topic, 'launcher' as Scope]),
  ) as Record<Topic, Scope>,
);

export const isTopic = (value: unknown): value is Topic =>
  typeof value === 'string' && Object.hasOwn(topicScopes, value);

/**
 * Whether a caller may hear a topic: it must be a topic, the caller must
 * hold its scope, and its kind must be one that may ever hold it, as for
 * a method. `topic` is untrusted.
 */
export function mayHear(
  principal: Principal,
  scopes: ReadonlySet<Scope>,
  topic: unknown,
): boolean {
  if (!isTopic(topic)) return false;
  const scope = topicScopes[topic];
  return scopes.has(scope) && mayHold(principal, scope);
}
