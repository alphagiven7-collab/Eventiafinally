'use client';

import { usePathname, useRouter } from 'next/navigation';
import { Refine, type I18nProvider } from '@refinedev/core';
import routerProvider from '@refinedev/nextjs-router';
import { dataProvider } from '@refinedev/supabase';
import { ThemedLayout, ThemedTitle, useNotificationProvider } from '@refinedev/antd';
import { App as AntdApp, ConfigProvider } from 'antd';
import frFR from 'antd/locale/fr_FR';
import {
  BarChartOutlined,
  CalendarOutlined,
  DashboardOutlined,
  MessageOutlined,
  TeamOutlined,
} from '@ant-design/icons';
import type { AuthProvider } from '@refinedev/core';
import { createClient } from '@/lib/supabase/client';
import { isSupabaseReady } from '@/config/supabase';

const i18nProvider: I18nProvider = {
  translate: (key, options, defaultMessage) => {
    if (key === 'buttons.logout') return 'Déconnexion';
    if (typeof defaultMessage === 'string') return defaultMessage;
    if (typeof options === 'string') return options;
    return key;
  },
  changeLocale: async () => {},
  getLocale: () => 'fr',
};

const theme = {
  token: {
    colorPrimary: '#7c3aed',
    colorInfo: '#2563eb',
    colorLink: '#7c3aed',
    borderRadius: 12,
    fontFamily: "Inter, 'Segoe UI', sans-serif",
  },
};

const authProvider: AuthProvider = {
  login: async () => ({ success: true, redirectTo: '/auth/login?redirect=/admin' }),
  logout: async () => {
    if (isSupabaseReady()) await createClient().auth.signOut();
    return { success: true, redirectTo: '/auth/login' };
  },
  check: async () => {
    if (!isSupabaseReady()) return { authenticated: false, redirectTo: '/auth/login?redirect=/admin' };
    const { data } = await createClient().auth.getSession();
    if (!data.session) return { authenticated: false, redirectTo: '/auth/login?redirect=/admin' };
    return { authenticated: true };
  },
  onError: async (error) => ({ error }),
  getIdentity: async () => {
    if (!isSupabaseReady()) return null;
    const { data } = await createClient().auth.getUser();
    if (!data.user) return null;
    return { id: data.user.id, name: data.user.email || 'Admin' };
  },
  getPermissions: async () => 'super_admin',
};

function AdminRefine({ children }: { children: React.ReactNode }) {
  const pathname = usePathname(),
    router = useRouter();
  const mobilePages = [
    ['/admin', 'Vue d’ensemble'],
    ['/admin/demandes', 'Commandes et demandes'],
    ['/admin/preparations', 'Préparations'],
    ['/admin/evenements', 'Mariages'],
    ['/admin/comptes', 'Comptes'],
    ['/admin/visites', 'Statistiques'],
  ];
  const mobilePage =
    mobilePages
      .filter(([path]) => pathname === path || (path !== '/admin' && pathname.startsWith(path + '/')))
      .at(-1)?.[0] || '/admin';
  const notificationProvider = useNotificationProvider();
  const supabaseReady = isSupabaseReady();

  return (
    <Refine
      routerProvider={routerProvider}
      dataProvider={supabaseReady ? dataProvider(createClient()) : undefined}
      authProvider={authProvider}
      notificationProvider={notificationProvider}
      resources={[
        {
          name: 'dashboard',
          list: '/admin',
          meta: { label: 'Vue d’ensemble', icon: <DashboardOutlined /> },
        },
        {
          name: 'users',
          list: '/admin/comptes',
          meta: { label: 'Comptes', icon: <TeamOutlined /> },
        },
        {
          name: 'events',
          list: '/admin/evenements',
          show: '/admin/evenements/show/:id',
          meta: { label: 'Mariages', icon: <CalendarOutlined /> },
        },
        {
          name: 'visites',
          list: '/admin/visites',
          meta: { label: 'Clics invitations', icon: <BarChartOutlined /> },
        },
        {
          name: 'preparations',
          list: '/admin/preparations',
          show: '/admin/preparations/:owner',
          meta: { label: 'Préparations gratuites', icon: <TeamOutlined /> },
        },
        {
          name: 'demandes',
          list: '/admin/demandes',
          show: '/admin/demandes/show/:id',
          meta: { label: 'Commandes et demandes', icon: <MessageOutlined /> },
        },
      ]}
      options={{ syncWithLocation: false, warnWhenUnsavedChanges: false }}
      i18nProvider={i18nProvider}
    >
      <style>{`
        @media (max-width: 991px) {
          .ant-segmented { max-width: 100%; }
          .ant-card-head { padding-left: 12px; padding-right: 12px; }
          .ant-card .ant-card-body { padding: 12px; }
          .ant-select { max-width: 100%; }
          .ant-layout-content { min-width: 0; padding: 56px 12px 20px !important; }
          .ant-layout-content > div { min-width: 0; max-width: 100%; }
          .ant-card-body { overflow-wrap: anywhere; }
          .ant-tabs-nav-list { max-width: 100%; }
          .ant-tag { white-space: normal; }
          .ant-btn { min-height: 40px; }
          .ant-pagination { flex-wrap: wrap; }
          .ant-modal { max-width: calc(100vw - 24px); }
        }
      `}</style>
      <ThemedLayout Title={(props) => <ThemedTitle {...props} text="Eventia" />}>
        <div className="mb-4 min-[992px]:hidden">
          <label className="block text-xs font-semibold text-gray-500">
            Administration
            <select
              aria-label="Page de l’administration"
              value={mobilePage}
              onChange={(e) => router.push(e.target.value)}
              className="mt-1 min-h-11 w-full rounded-xl border border-gray-200 bg-white px-3 text-sm text-gray-900"
            >
              {mobilePages.map(([path, label]) => (
                <option key={path} value={path}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>
        {children}
      </ThemedLayout>
    </Refine>
  );
}

export default function AdminShell({ children }: { children: React.ReactNode }) {
  return (
    <ConfigProvider locale={frFR} theme={theme}>
      <AntdApp>
        <AdminRefine>{children}</AdminRefine>
      </AntdApp>
    </ConfigProvider>
  );
}
