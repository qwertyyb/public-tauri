import type * as coreApi from '@public-tauri/core';
// import { CORE_API_KEY } from '@public-tauri/core/const';
import type { IPluginLifecycle, ICommand, IAction } from '@public-tauri/schema';
export type * from '@public-tauri/schema';

/** Actions for the host ActionBar in view-mode plugins: first entry is main (↵), the rest go to “more”. */
export type PluginShellAction = IAction & { action?: () => void };

/** 判断是否在插件内，如果在插件内，就通过 wujie 调用，否则就从 core 调用 */

const CORE_API_KEY = Symbol.for('public-core-api');
/** 宿主加载插件模块前写入。模块初始化时会抓住这份对象，因此每个插件各有自己的 channel。 */
const HOST_PLUGIN_BRIDGE_KEY = Symbol.for('public-host-plugin-bridge');

declare global {
  interface Window {
    $wujie?: {
      props?: { [key: string]: any }
    }
    IS_IN_WUJIE_ENV?: boolean
    [CORE_API_KEY]: typeof coreApi
    [HOST_PLUGIN_BRIDGE_KEY]?: { [key: string]: any }
  }
}

const pluginBridge = window.$wujie?.props || window[HOST_PLUGIN_BRIDGE_KEY];
const api: typeof coreApi = pluginBridge as typeof coreApi || window[CORE_API_KEY];
const getChannel = (): coreApi.PluginChannel => {
  if (pluginBridge?.channel) return pluginBridge.channel;
  throw new Error('channel is not supported in current environment');
};

const callBridge = (name: string, args: unknown[]) => {
  const fn = pluginBridge?.[name];
  if (typeof fn !== 'function') {
    throw new Error(`${name} is not supported in current environment`);
  }
  return fn(...args);
};

export const { clipboard, dialog, mainWindow, fetch, utils, screen, WebviewWindow, Database, storage, showSaveFilePicker, showOpenFilePicker, fs, shell, opener, resolveFileIcon, resolveLocalPath, Webview, NativeWindow } = api || {};

export const channel: coreApi.PluginChannel = {
  invoke: (name, ...args) => getChannel().invoke(name, ...args),
  handle: (name, callback) => getChannel().handle(name, callback),
  emit: (event, ...args) => getChannel().emit(event, ...args),
  on: (event, callback) => getChannel().on(event, callback),
  once: (event, callback) => getChannel().once(event, callback),
  off: (event, callback) => getChannel().off(event, callback),
};

export const updateCommands = (commands: ICommand[]): void => {
  callBridge('updateCommands', [commands]);
};

export const updateCommand = (name: string, command: Partial<ICommand>): void => {
  callBridge('updateCommand', [name, command]);
};

export type LaunchCommandOptions = { pluginName?: string, commandName: string, query?: string, payload?: any };

export const launchCommand = (options: LaunchCommandOptions): void => {
  callBridge('launchCommand', [options]);
};

export const getPreferences = <T extends Record<string, any> = Record<string, any>>(): T => {
  const read = pluginBridge?.getPreferences;
  if (typeof read !== 'function') {
    throw new Error('getPreferences is not supported in current environment');
  }
  return (read() || {}) as T;
};

export const updateActions = (actions: PluginShellAction[]): void => {
  callBridge('updateActions', [actions]);
};

export const definePlugin = (options: (app: {
  updateCommands: (commands: ICommand[]) => void
  updateCommand: (name: string, command: Partial<ICommand>) => void
  launchCommand: (options: LaunchCommandOptions) => void
  getPreferences: typeof getPreferences
}) => IPluginLifecycle) => options;

export const updateSearchBarValue = (value: string): void => {
  callBridge('updateSearchBarValue', [value]);
};

export const updateSearchBarVisible = (visible: boolean): void => {
  callBridge('updateSearchBarVisible', [visible]);
};

export const openPluginPreferences = (): void | Promise<void> => callBridge('openPluginPreferences', []);

export const openCommandPreferences = (command: string): void | Promise<void> => callBridge('openCommandPreferences', [command]);
