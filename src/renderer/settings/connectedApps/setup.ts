// What the person pastes into an AI app to connect it to Offlane: the
// exact setup, written out in full with its key, never shortened, so what
// they copy is what runs. Offlane writes nothing into another app's files;
// the person copies it there.

/** Where the installed app keeps the program AI apps start, for a build
 *  that has none of its own. */
export const installedProgram =
  '/Applications/Offlane.app/Contents/Resources/offlane-mcp';

/** The name AI apps list Offlane under. */
export const serverName = 'offlane';

/** The environment variable the program reads its key from. */
export const keyVariable = 'OFFLANE_KEY';

/**
 * A word as a shell reads it back unchanged: as it is when it holds only
 * characters a shell leaves alone, otherwise in single quotes, a quote
 * inside written as '\''.
 */
export function shellWord(word: string): string {
  if (/^[A-Za-z0-9_@%+=:,./-]+$/.test(word)) return word;
  return `'${word.replace(/'/g, `'\\''`)}'`;
}

/** The setup for an app that reads a JSON file of servers. */
export function desktopSetup(program: string, key: string): string {
  return JSON.stringify(
    {
      mcpServers: {
        [serverName]: { command: program, env: { [keyVariable]: key } },
      },
    },
    null,
    2,
  );
}

/** The command that adds Offlane to an AI app run from the Terminal. */
export function codeSetup(program: string, key: string): string {
  return [
    'claude mcp add',
    serverName,
    '--env',
    shellWord(`${keyVariable}=${key}`),
    '--',
    shellWord(program),
  ].join(' ');
}
