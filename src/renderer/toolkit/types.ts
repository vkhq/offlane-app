import type { ComponentType } from 'react';

import type { ToolManifest as CoreToolManifest } from 'offlane-core/shared';
import type { AppIcon } from '../components/icons';

/**
 * What the rest of the app knows about a tool: its manifest, from the
 * core's tool catalogue, with the pictures only the app has. The sidebar,
 * Home, quick search, History and the tabs read only this; the tool's page
 * is loaded when it is first opened.
 */
export type ToolManifest = Omit<CoreToolManifest, 'icon'> & {
  /** The icon the manifest names, drawn. */
  icon: AppIcon;
  /** The card image on Home: a `banner.webp` beside the tool's page, made
   *  by `npm run banners`. */
  banner?: string;
};

/** A tool as the app lists it: its manifest and the group it is in. */
export type Tool = ToolManifest & { group: string };

export type ToolGroup = {
  id: string;
  name: string;
  /** Shown in the sidebar rail. */
  icon: AppIcon;
  tools: Tool[];
};

export type ToolPageProps = { tool: Tool };

/** A tool's page.tsx exports one of these as its default. */
export type ToolPage = ComponentType<ToolPageProps>;
