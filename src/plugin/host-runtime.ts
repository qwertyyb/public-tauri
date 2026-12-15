import type { IListViewCommand, IPluginLifecycle, IResultItem } from '@public-tauri/schema';
import { getEntryUrl } from './wujie-creator';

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

const loadHostModule = async (url: string) => {
  try {
    return await import(/* @vite-ignore */ url);
  } catch (err) {
    console.warn('[host-runtime] direct import failed, fallback to fetch+blob', url, err);
    const code = await fetch(url).then(response => {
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
};

/**
 * 在宿主页面执行插件的 preload 和 main。
 * 这些模块打包后的 API 会落到 window 上的 core，而不是 wujie props。
 */
export const startHostRuntime = async (options: {
  name: string
  commands: HostCommandModule[]
  mainUrl?: string
  onPlugin?: (plugin: IPluginLifecycle) => void
}): Promise<Record<string, IListViewCommand>> => {
  const hostCommands: Record<string, IListViewCommand> = {};

  await Promise.all(options.commands.map(async (item) => {
    try {
      const mod = await loadHostModule(item.url);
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
      const mod = await loadHostModule(options.mainUrl);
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
