import { AppShell } from '../components/AppShell';
import { TabsRouter } from '../components/TabsRouter';
import { useTabs } from '../components/tabs';

// The tabs say which page is showing, each keeping the pages it has visited;
// the router and the window's address follow them (see `useTabs`).
export function App() {
  const tabbed = useTabs();
  return (
    <TabsRouter path={tabbed.path} go={tabbed.go}>
      <AppShell tabbed={tabbed} />
    </TabsRouter>
  );
}
