import type {
  LauncherSettingsPatch,
  LauncherSettingsState,
} from '../../shared/launcher/types';
import { Select } from './LauncherSettings';
import { Row, Section } from './settingsParts';

/**
 * Settings › Launcher › Files and Results: what ↵ does on a file found,
 * where every tool's results are saved, and how long the second ↵ may
 * take.
 */
export function LauncherChoices({
  state,
  save,
}: {
  state: LauncherSettingsState;
  save: (patch: LauncherSettingsPatch) => void;
}) {
  return (
    <Section title="Files and Results">
      <Row
        label="Return on a File"
        note="What ↵ does on a file the launcher finds. ⇥ always shows what can be done with it."
      >
        <Select
          label="Return on a file"
          value={state.returnOnFile}
          options={[
            { value: 'open', label: 'Open' },
            { value: 'actions', label: 'Show What Can Be Done' },
          ]}
          onChange={(value) =>
            save({ returnOnFile: value === 'actions' ? 'actions' : 'open' })
          }
        />
      </Row>
      <Row
        label="Save Results"
        note="For every tool, from the launcher or a page. Beside the original, macOS may ask first for some folders; links, downloads and pasted or recorded files always go to the save folder, as does a file in a folder Offlane can't write to. ⌘K on an action saves the other way once."
      >
        <Select
          label="Save results"
          value={state.saveResults}
          options={[
            { value: 'folder', label: 'In the Save Folder' },
            { value: 'beside', label: 'Beside the Original' },
          ]}
          onChange={(value) =>
            save({ saveResults: value === 'beside' ? 'beside' : 'folder' })
          }
        />
      </Row>
      <Row
        label="Time to Confirm"
        note="How long you have to press ↵ again for something that asks twice, such as Move to Trash or a long run."
      >
        <Select
          label="Time to confirm"
          value={String(state.confirmSeconds)}
          options={[
            { value: '2', label: '2 Seconds' },
            { value: '5', label: '5 Seconds' },
          ]}
          onChange={(value) => save({ confirmSeconds: value === '5' ? 5 : 2 })}
        />
      </Row>
    </Section>
  );
}
