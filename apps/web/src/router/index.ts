import type { UserRole } from '@bookpadel/shared';
import { watch } from 'vue';
import { createRouter, createWebHistory } from 'vue-router';
import { whenSessionLost } from '@/api/client.ts';
import { i18n } from '@/plugins/i18n.ts';
import { useSessionStore } from '@/stores/session.ts';
import type { ro } from '@/locales/ro.ts';

declare module 'vue-router' {
  interface RouteMeta {
    title: keyof typeof ro.titles;
    /** "guest" is for logged-out people, "user" for anyone logged in, a role only for that role. */
    access?: 'guest' | 'user' | UserRole;
    /** Uses the whole height on phones, without the bar at the bottom. */
    isChat?: boolean;
  }
}

export const router = createRouter({
  history: createWebHistory(),
  // Choosing a day or an hour only changes the query; the page must not jump.
  scrollBehavior: (to, from, saved) => saved ?? (to.path === from.path ? false : { top: 0 }),
  routes: [
    // The interface kit's gallery, only while developing.
    ...(import.meta.env.DEV ? [{ path: '/kit', name: 'kit', component: () => import('@/views/KitView.vue'), meta: { title: 'landing' } as const }] : []),
    { path: '/', name: 'landing', component: () => import('@/views/LandingView.vue'), meta: { title: 'landing', access: 'guest' } },
    { path: '/login', name: 'login', component: () => import('@/views/LoginView.vue'), meta: { title: 'login', access: 'guest' } },
    { path: '/register', name: 'register', component: () => import('@/views/RegisterView.vue'), meta: { title: 'register', access: 'guest' } },
    { path: '/forgot-password', name: 'forgot-password', component: () => import('@/views/ForgotPasswordView.vue'), meta: { title: 'forgotPassword' } },
    { path: '/reset-password', name: 'reset-password', component: () => import('@/views/ResetPasswordView.vue'), meta: { title: 'resetPassword' } },
    { path: '/complete-registration', name: 'complete-registration', component: () => import('@/views/CompleteRegistrationView.vue'), meta: { title: 'completeRegistration' } },
    { path: '/welcome', name: 'welcome', component: () => import('@/views/WelcomeView.vue'), meta: { title: 'welcome', access: 'player' } },
    { path: '/home', name: 'home', component: () => import('@/views/HomeView.vue'), meta: { title: 'home', access: 'user' } },
    { path: '/profile', name: 'profile', component: () => import('@/views/ProfileView.vue'), meta: { title: 'profile', access: 'user' } },
    { path: '/clubs', name: 'clubs', component: () => import('@/views/clubs/ClubSearch.vue'), meta: { title: 'clubs' } },
    { path: '/clubs/:id', name: 'club-page', component: () => import('@/views/clubs/ClubPage.vue'), props: true, meta: { title: 'clubs' } },
    { path: '/matches', name: 'matches', component: () => import('@/views/matches/OpenMatches.vue'), meta: { title: 'matches', access: 'player' } },
    { path: '/join/:token', name: 'join', component: () => import('@/views/matches/JoinPage.vue'), props: true, meta: { title: 'join' } },
    { path: '/friends', name: 'friends', component: () => import('@/views/friends/FriendsPage.vue'), meta: { title: 'friends', access: 'player' } },
    { path: '/players/:id', name: 'player', component: () => import('@/views/friends/PlayerPage.vue'), props: true, meta: { title: 'player', access: 'player' } },
    // Notifications open from the bell in the header; old links land on the home page.
    { path: '/notifications', redirect: { name: 'home' } },
    {
      path: '/messages',
      component: () => import('@/views/messages/MessagesLayout.vue'),
      meta: { title: 'messages', access: 'player' },
      children: [
        { path: '', name: 'messages', component: () => import('@/views/messages/NoConversation.vue') },
        { path: 'with/:playerId', name: 'message-player', component: () => import('@/views/messages/ConversationPage.vue'), props: true, meta: { title: 'messages', isChat: true } },
        { path: ':id', name: 'conversation', component: () => import('@/views/messages/ConversationPage.vue'), props: true, meta: { title: 'messages', isChat: true } },
      ],
    },
    { path: '/bookings', name: 'bookings', component: () => import('@/views/bookings/BookingList.vue'), meta: { title: 'bookings', access: 'player' } },
    { path: '/bookings/:id', name: 'booking', component: () => import('@/views/bookings/BookingPage.vue'), props: true, meta: { title: 'booking', access: 'player' } },
    {
      path: '/club',
      component: () => import('@/views/club/ClubLayout.vue'),
      meta: { title: 'club', access: 'club' },
      children: [
        { path: '', name: 'club', component: () => import('@/views/club/ClubOverview.vue') },
        { path: 'calendar', name: 'club-calendar', component: () => import('@/views/club/ClubCalendar.vue') },
        { path: 'details', name: 'club-details', component: () => import('@/views/club/ClubDetailsPage.vue') },
        { path: 'courts', name: 'club-courts', component: () => import('@/views/club/ClubCourts.vue') },
        { path: 'schedule', name: 'club-schedule', component: () => import('@/views/club/ClubSchedule.vue') },
        { path: 'payments', name: 'club-payments', component: () => import('@/views/club/ClubPayments.vue') },
        { path: 'invoicing', name: 'club-invoicing', component: () => import('@/views/club/ClubInvoicing.vue') },
        { path: 'prices', name: 'club-prices', component: () => import('@/views/club/ClubPrices.vue') },
      ],
    },
    { path: '/admin/clubs', name: 'admin-clubs', component: () => import('@/views/admin/AdminClubs.vue'), meta: { title: 'adminClubs', access: 'admin' } },
    { path: '/admin/clubs/:id', name: 'admin-club', component: () => import('@/views/admin/AdminClub.vue'), props: true, meta: { title: 'adminClubs', access: 'admin' } },
    { path: '/simulated-payment/:id', name: 'simulated-payment', component: () => import('@/views/SimulatedPayment.vue'), props: true, meta: { title: 'simulatedPayment', access: 'player' } },
    { path: '/admin/data-requests', name: 'admin-data-requests', component: () => import('@/views/admin/AdminDataRequests.vue'), meta: { title: 'adminDataRequests', access: 'admin' } },
    { path: '/data-request', name: 'data-request', component: () => import('@/views/DataRequestView.vue'), meta: { title: 'dataRequest' } },
    { path: '/admin/reports', name: 'admin-reports', component: () => import('@/views/admin/AdminReports.vue'), meta: { title: 'adminReports', access: 'admin' } },
    { path: '/:path(.*)*', name: 'not-found', component: () => import('@/views/NotFoundView.vue'), meta: { title: 'notFound' } },
  ],
});

router.beforeEach(async (to) => {
  const session = useSessionStore();
  await session.ensureLoaded();
  const { access } = to.meta;
  if (access === 'guest' && session.isLoggedIn) return { name: 'home' };
  if (!access || access === 'guest') return true;
  if (!session.user) return { name: 'login', query: { redirect: to.fullPath } };
  const { role } = session.user;
  if (to.name === 'home' && role !== 'player') return { name: role === 'club' ? 'club' : 'admin-clubs' };
  if (access !== 'user' && access !== role) return { name: 'home' };
  return true;
});

watch(
  [router.currentRoute, i18n.global.locale],
  ([route]) => {
    if (route.meta.title) document.title = `${i18n.global.t(`titles.${route.meta.title}`)} · BookPadel`;
  },
);

whenSessionLost(() => {
  useSessionStore().setUser(null);
  const { fullPath, name } = router.currentRoute.value;
  if (name !== 'login') void router.push({ name: 'login', query: { redirect: fullPath } });
});
