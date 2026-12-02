// A translation's result card: the original and the translation side by
// side (one above the other in a narrow window). See text-result for a
// plain text.

import { TextResult } from '../../../src/renderer/toolkit/TextResult';
import { madeOnThisMac } from '../../../src/shared/textResult';
import { Column, none } from './text-result';

const original = [
  'Le port était calme ce matin-là. Les bateaux de pêche se balançaient doucement contre la jetée.',
  'Élodie passa devant le café du coin, où le patron installait déjà les chaises.',
  'Sur l’ardoise : soupe de poisson, crêpes, et une tarte aux pommes encore tiède.',
].join('\n\n');

const translation = [
  'The harbour was quiet that morning. The fishing boats rocked gently against the pier.',
  'Élodie walked past the café on the corner, where the owner was already setting out the chairs.',
  'On the board: fish soup, crêpes, and an apple tart still warm.',
].join('\n\n');

export default function Story() {
  return (
    <Column>
      <TextResult
        title="Le Port-en.txt"
        details="TXT · 302 bytes"
        original={{ kind: 'plain', text: original }}
        text={{ kind: 'plain', text: translation }}
        made={madeOnThisMac('translate')}
        onOpen={none}
        onReveal={none}
        onMenu={none}
      />
    </Column>
  );
}
