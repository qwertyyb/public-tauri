import type { ICommand, IListViewCommand, IPluginLifecycle, IPluginManifest } from '@public-tauri/schema';

export interface IRunningPlugin {
  plugin?: IPluginLifecycle
  path: string
  manifest: IPluginManifest
  commands: ICommand[]
  settings?: IPluginSettings
  entryUrl?: string
  events?: EventTarget
  /** 宿主插件等 hostReady；其余插件在首次使用时登记服务并创建页面 */
  ensureRuntime?: () => Promise<void>
  /** 进入插件页面时取消空闲回收 */
  retainRuntime?: () => void
  /** 离开插件页面后，空闲一段时间再拆掉 wujie 和 worker */
  releaseRuntime?: () => void
  /** runtime 为 host 时，preload / main 在宿主里加载完成后 resolve */
  hostReady?: Promise<void>
  /** runtime 为 host 的 listView 命令，key 是 command.name */
  hostCommands?: Record<string, IListViewCommand>
}

export interface ISettings {
  launchAtLogin: boolean,
  shortcuts: string,
  clearTimeout: number,
}

export interface ICommandSettings {
  alias?: string
  shortcut?: string
  disabled?: boolean
  preferences?: Record<string, any>
}

export interface IPluginSettings {
  disabled?: boolean,
  commands: Record<string, ICommandSettings | undefined>,
  preferences?: Record<string, string | number | boolean>
}

export type IPluginsSettings = Record<string, IPluginSettings | undefined>;

export interface ActionPanelAction {
  name: string;
  icon?: string;
  title?: string;
  styleType?: 'default' | 'warning' | 'danger';
  action?: () => void;
}
