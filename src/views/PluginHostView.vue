<template>
  <PublicLayout
    :left-action-panel="leftActionPanel"
    class="plugin-view"
    :main-action="mainAction"
    :right-action-panel="rightActionPanel"
  >
    <template #top>
      <InputBar
        v-if="searchBarVisible"
        v-model="input"
        class="input-bar"
        :placeholder="searchBarPlaceholder"
        @escape="escapeHandler"
      />
    </template>
    <template #action-left-trigger>
      <img
        :src="command.icon || plugin.manifest.icon"
        alt=""
        class="command-icon"
      >
      <span class="command-title">{{ displayTitle }}</span>
    </template>
    <CommandListView
      v-if="listCommand"
      class="host-list"
      :command="listCommand"
      :default-query="query"
      :options="options"
      :events="events"
    />
  </PublicLayout>
</template>

<script setup lang="ts">
import PublicLayout from '@/components/PublicLayout.vue';
import InputBar from '@/components/InputBar.vue';
import CommandListView from '@public-tauri/api/components/CommandListView.vue';
import type { ActionPanel } from '@/components/ActionBar.vue';
import type { ActionPanelAction, IRunningPlugin } from '@/types/plugin';
import type { ICommand, ICommandActionOptions, IListViewCommand } from '@public-tauri/schema';
import { onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { popView } from '@/plugin/utils';

const props = defineProps<{
  plugin: IRunningPlugin,
  command: ICommand,
  query?: string,
  options?: ICommandActionOptions,
}>();

const events = new EventTarget();
const listCommand = shallowRef<IListViewCommand>();

const searchBarVisible = ref(false);
const input = ref<{ keyword: string, files: File[] }>({ keyword: props.query ?? '', files: [] });
const searchBarPlaceholder = ref('search...');
watch(() => input.value.keyword, (val) => {
  events.dispatchEvent(new CustomEvent('search', { detail: { keyword: val } }));
});

const leftActionPanel: ActionPanel = {
  title: props.plugin.manifest.title,
  actions: [
    { name: 'config-command', title: '配置命令', icon: 'settings' },
    { name: 'config-plugin', title: '配置插件', icon: 'settings' },
  ],
};

const displayTitle = ref(props.command.title);
watch(() => props.command.title, (nextTitle) => {
  displayTitle.value = nextTitle;
});

const mainAction = ref<ActionPanelAction>();
const rightActionPanel = ref<ActionPanel>();

const actionsUpdateHandler = (event: Event) => {
  const detail = (event as CustomEvent<{ actions: ActionPanelAction[] | undefined }>).detail;
  const [firstAction, ...restActions] = detail.actions ?? [];
  mainAction.value = firstAction;
  rightActionPanel.value = {
    title: '更多操作',
    actions: restActions,
  };
};

const searchBarVisibleHandler = (event: Event) => {
  searchBarVisible.value = (event as CustomEvent<{ visible: boolean }>).detail.visible;
};

const searchBarValueHandler = (event: Event) => {
  input.value.keyword = (event as CustomEvent<{ value: string }>).detail.value;
};

const navigationTitleHandler = (event: Event) => {
  displayTitle.value = (event as CustomEvent<{ title: string }>).detail.title || props.command.title;
};

const searchBarPlaceholderHandler = (event: Event) => {
  searchBarPlaceholder.value = (event as CustomEvent<{ placeholder: string }>).detail.placeholder;
};

events.addEventListener('updateActions', actionsUpdateHandler);
events.addEventListener('updateSearchBarVisible', searchBarVisibleHandler);
events.addEventListener('updateSearchBarValue', searchBarValueHandler);
events.addEventListener('updateNavigationTitle', navigationTitleHandler);
events.addEventListener('updateSearchBarPlaceholder', searchBarPlaceholderHandler);

onBeforeUnmount(() => {
  events.removeEventListener('updateActions', actionsUpdateHandler);
  events.removeEventListener('updateSearchBarVisible', searchBarVisibleHandler);
  events.removeEventListener('updateSearchBarValue', searchBarValueHandler);
  events.removeEventListener('updateNavigationTitle', navigationTitleHandler);
  events.removeEventListener('updateSearchBarPlaceholder', searchBarPlaceholderHandler);
});

const escapeHandler = () => {
  popView();
};

void props.plugin.hostReady?.then(() => {
  listCommand.value = props.plugin.hostCommands?.[props.command.name];
});
</script>

<style lang="scss" scoped>
.plugin-view {
  --nav-width: 36px;
}
.host-list {
  height: 100%;
}
.command-icon {
  width: 16px;
  height: 16px;
  margin-right: 8px;
  user-select: none;
  -webkit-user-select: none;
}
.command-title {
  user-select: none;
  -webkit-user-select: none;
  font-size: 14px;
  opacity: 0.6;
}
</style>
