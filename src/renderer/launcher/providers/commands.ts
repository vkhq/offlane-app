import {
  APP_COMMANDS,
  type CommandId,
  ITEM_ACTIONS,
} from '../../../shared/launcher/commands';
import { isSystemCommand } from '../../../shared/launcher/systemCommands';
import type { LauncherItem } from '../../../shared/launcher/types';
import {
  type AppIcon,
  Calculator,
  CircleHalf,
  Clock,
  Eject,
  EyeOff,
  Files,
  FileText,
  FolderOpen,
  House,
  Info,
  LayoutList,
  Link2,
  Lock,
  MapPin,
  LogOut,
  Moon,
  Play,
  Plus,
  Power,
  RotateCw,
  SlidersHorizontal,
  Square,
  TextQuote,
  Trash,
  Volume2,
  VolumeX,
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
  'command:calc-history': Calculator,
  'command:create-quicklink': Plus,
  'command:edit-quicklinks': LayoutList,
  'command:quicklink-library': Link2,
  'command:start-timer': Clock,
  'command:pomodoro': Clock,
  'command:timers': LayoutList,
  'command:clipboard-history': Files,
  'command:search-snippets': TextQuote,
  'command:create-snippet': Plus,
  'command:import-snippets': FileText,
  'command:choose-file': FolderOpen,
  'command:keep-open': MapPin,
  'command:about-launcher': Info,
  'command:launcher-settings': SlidersHorizontal,
  'command:system-sleep': Moon,
  'command:system-lock': Lock,
  'command:system-empty-trash': Trash,
  'command:system-eject': Eject,
  'command:system-volume-up': Volume2,
  'command:system-volume-down': Volume2,
  'command:system-mute': VolumeX,
  'command:system-dark-mode': CircleHalf,
  'command:system-hidden-files': EyeOff,
  'command:system-restart': RotateCw,
  'command:system-shut-down': Power,
  'command:system-log-out': LogOut,
};

/** The command ⌘, runs, which isn't listed. */
export const launcherSettingsItem: LauncherItem = {
  id: 'command:launcher-settings',
  source: 'command',
  title: 'Launcher Settings',
  actions: [...ITEM_ACTIONS.command],
};

/** The app commands, ranked alongside the tools. */
export const commandItems: LauncherItem[] = APP_COMMANDS.filter(
  (command) => !('unlisted' in command),
).map((command) => ({
  id: command.id,
  source: 'command',
  title: command.title,
  subtitle: isSystemCommand(command.id) ? 'System' : 'Offlane',
  keywords: [...command.keywords],
  actions: [...ITEM_ACTIONS.command],
  ...('confirm' in command && { confirm: command.confirm }),
}));
