import type { ICommand, IListViewCommand, IPluginLifecycle, IResultItem } from '@public-tauri/schema';
import {
  clipboard,
  createPluginChannel,
  createPluginStorage,
  Database,
  dialog,
  fetch,
  fs,
  mainWindow,
  NativeWindow,
  opener,
  resolveFileIcon,
  resolveLocalPath,
  screen,
  shell,
  showOpenFilePicker,
  showSaveFilePicker,
  utils,
  Webview,
  WebviewWindow,
} from '@public-tauri/core';
import { getEntryUrl } from './wujie-creator';

/** 与 packages/api 里的 Symbol.for 保持一致。插件包在求值时抓住当时的桥。 */
const HOST_PLUGIN_BRIDGE_KEY = Symbol.for('public-host-plugin-bridge');

export interface HostPluginShell {
  updateCommands: (commands: ICommand[]) => void
  updateCommand: (name: string, command: Partial<ICommand>) => void
  launchCommand: (options: { pluginName?: string, commandName: string, query?: string, payload?: any }) => void
  getPreferences: () => Record<string, any>
}

export interface HostCommandModule {
  name: string
  url: string
}

const hasAssetScheme = (value: string) => /^(?:[a-z][a-z0-9+.-]*:|\/)/i.test(value);

/** 把列表项里的相对图标解析到插件静态目录，宿主页面没有插件自己的 base URL。 */
const resolveHostAsset = (pluginName: string, icon?: string) => {
  if (!icon || hasAssetScheme(icon)) return icon;
  return new URL(icon, getEntryUrl(pluginName, '/')).href;
};

const mapListIcons = (pluginName: string, list: IResultItem[]) => list.map(item => (
  item.icon ? { ...item, icon: resolveHostAsset(pluginName, item.icon) } : item
));

const adaptHostListCommand = (pluginName: string, command: IListViewCommand): IListViewCommand => ({
  ...command,
  onShow(query, options, setList) {
    command.onShow?.(query, options, (list) => setList(mapListIcons(pluginName, list)));
  },
  onSearch(keyword, setList) {
    return command.onSearch?.(keyword, (list) => setList(mapListIcons(pluginName, list)));
  },
});

let loadQueue: Promise<void> = Promise.resolve();

/** 同一时刻只求值一个插件模块，避免桥被另一个插件盖掉。 */
const loadHostModule = (url: string, bridge: Record<string, unknown>) => {
  const run = loadQueue.then(async () => {
    const hostWindow = window as unknown as Record<symbol, unknown>;
    const previous = hostWindow[HOST_PLUGIN_BRIDGE_KEY];
    hostWindow[HOST_PLUGIN_BRIDGE_KEY] = bridge;
    try {
      try {
        return await import(/* @vite-ignore */ url);
      } catch (err) {
        console.warn('[host-runtime] direct import failed, fallback to fetch+blob', url, err);
        const code = await window.fetch(url).then(response => {
          if (!response.ok) throw new Error(`failed to fetch ${url}: ${response.status}`);
          return response.text();
        });
        const blobUrl = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
        try {
          return await import(/* @vite-ignore */ blobUrl);
        } finally {
          URL.revokeObjectURL(blobUrl);
        }
      }
    } finally {
      hostWindow[HOST_PLUGIN_BRIDGE_KEY] = previous;
    }
  });
  loadQueue = run.then(() => undefined, () => undefined);
  return run;
};

const createHostBridge = (options: {
  name: string
  hasServerModule?: boolean
  shell?: HostPluginShell
}) => ({
  clipboard,
  dialog,
  mainWindow,
  fetch,
  utils,
  screen,
  WebviewWindow,
  Database,
  showSaveFilePicker,
  showOpenFilePicker,
  fs,
  resolveFileIcon,
  resolveLocalPath,
  shell,
  opener,
  Webview,
  NativeWindow,
  storage: createPluginStorage(options.name),
  channel: createPluginChannel(options.name, { hasServerModule: options.hasServerModule !== false }),
  updateCommands: (commands: ICommand[]) => options.shell?.updateCommands(commands),
  updateCommand: (name: string, command: Partial<ICommand>) => options.shell?.updateCommand(name, command),
  launchCommand: (launchOptions: { pluginName?: string, commandName: string, query?: string, payload?: any }) => {
    options.shell?.launchCommand(launchOptions);
  },
  getPreferences: () => options.shell?.getPreferences() || {},
});

/**
 * 在宿主页面执行插件的 preload 和 main。
 * 这些模块打包后的 API 会落到 window 上的 core，而不是 wujie props。
 */
export const startHostRuntime = async (options: {
  name: string
  commands: HostCommandModule[]
  mainUrl?: string
  hasServerModule?: boolean
  shell?: HostPluginShell
  onPlugin?: (plugin: IPluginLifecycle) => void
}): Promise<Record<string, IListViewCommand>> => {
  const hostCommands: Record<string, IListViewCommand> = {};
  const bridge = createHostBridge(options);

  await Promise.all(options.commands.map(async (item) => {
    try {
      const mod = await loadHostModule(item.url, bridge);
      const command = mod.default as IListViewCommand | undefined;
      if (!command) {
        console.error(`[host-runtime] ${options.name}/${item.name} has no default export`);
        return;
      }
      hostCommands[item.name] = adaptHostListCommand(options.name, command);
    } catch (err) {
      console.error(`[host-runtime] failed to load ${options.name}/${item.name}`, err);
    }
  }));

  if (options.mainUrl) {
    try {
      const mod = await loadHostModule(options.mainUrl, bridge);
      const createPlugin = mod.default ?? mod;
      if (typeof createPlugin === 'function') {
        options.onPlugin?.(await createPlugin());
      }
    } catch (err) {
      console.error(`[host-runtime] failed to load main for ${options.name}`, err);
    }
  }

  return hostCommands;
};
