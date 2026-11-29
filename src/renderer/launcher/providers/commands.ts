import {
  APP_COMMANDS,
  type CommandId,
  ITEM_ACTIONS,
} from '../../../shared/launcher/commands';
import type { LauncherItem } from '../../../shared/launcher/types';
import {
  type AppIcon,
  Clock,
  FolderOpen,
  House,
  Play,
  SlidersHorizontal,
  Square,
  X,
} from '../../components/icons';

// Offlane's app commands, as launcher items. The list itself is shared
// (shared/launcher/commands.ts), so main knows exactly which ids it may run;
// this adds only how each looks.

/** Each command's icon, on its row's tile. */
export const commandIcons: Record<CommandId, AppIcon> = {
  'command:open-offlane': House,
  'command:history': Clock,
  'command:settings': SlidersHorizontal,
  'command:show-save-folder': FolderOpen,
  'command:pause-downloads': Square,
  'command:resume-downloads': Play,
  'command:quit': X,
};

/** The app commands, ranked alongside the tools. */
export const commandItems: LauncherItem[] = APP_COMMANDS.map((command) => ({
  id: command.id,
  source: 'command',
  title: command.title,
  subtitle: 'Offlane',
  keywords: [...command.keywords],
  actions: [...ITEM_ACTIONS.command],
}));
