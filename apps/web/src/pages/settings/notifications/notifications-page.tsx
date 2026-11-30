import { useCallback, useState } from 'react';
import { useNavigate, useRouterState } from '@tanstack/react-router';
import { supportFlagFor, type NotificationTrigger } from '@arclight/shared';
import { eventFlagLabel } from '../../../api/notifications.js';
import { Button, Tabs } from '../../../arclight/index.js';
import { SettingsPage } from '../settings-layout.js';
import { SettingsSection } from '../shared.js';
import { AlertSettingsSection } from './alert-settings-section.js';
import { notificationTestOutcome } from '../../../features/notifications/labels.js';
import { MobileAppSection } from '../../../features/mobile/mobile-app-section.js';
import { RulesTab } from './rules-tab.js';
import { ServicesTab } from './services-tab.js';
import { TemplatesTab } from './templates-tab.js';
import './notifications.css';
import { t } from '../../../i18n/index.js';

// Settings > Notifications: three tabs (`?tab=`). Notifications pick events and the services
// they go to; Services are the connections (Discord, email...); Templates is the global
// template library. Quiet hours / daily summary and the mobile app sit under Notifications.
//
// The legacy trigger helpers below (On grab, request and download triggers) still serve the
// media-server and podcast settings.

export { deliveryErrors, deliveryOptionsOf, statusOf } from './services-tab.js';
export { notificationTestOutcome };

/** `onGrab` -> "On grab", `onHealthIssue` -> "On health issue" (sentence case for tags). */
export function eventFlagTag(flag: string): string {
  const words = eventFlagLabel(flag).toLowerCase();
  return t('settings.notifications.onWords', { words });
}

/** The sitewide request and issue triggers, in display order. */
export const REQUEST_TRIGGERS = [
  'onRequestCreated',
  'onRequestApproved',
  'onRequestDeclined',
  'onRequestAvailable',
  'onIssueCreated',
  'onIssueUpdated',
] as const satisfies readonly NotificationTrigger[];

const REQUEST_TRIGGER_LABELS: Record<(typeof REQUEST_TRIGGERS)[number], string> = {
  get onRequestCreated() {
    return t('settings.notifications.newRequest');
  },
  get onRequestApproved() {
    return t('common.requestApproved');
  },
  get onRequestDeclined() {
    return t('settings.notifications.requestDeclined');
  },
  get onRequestAvailable() {
    return t('settings.notifications.requestAvailable');
  },
  get onIssueCreated() {
    return t('settings.notifications.newIssue');
  },
  get onIssueUpdated() {
    return t('settings.notifications.issueUpdated');
  },
};

export function requestTriggerLabel(flag: (typeof REQUEST_TRIGGERS)[number]): string {
  return REQUEST_TRIGGER_LABELS[flag];
}

/** Download-problem triggers (timeline, kill switch, disk space) and the daily summary, in display order. */
export const DOWNLOAD_TRIGGERS = [
  'onDownloadStalled',
  'onDownloadRejected',
  'onImportProblem',
  'onDownloadRecovered',
  'onKillSwitch',
  'onKillSwitchResumed',
  'onDiskSpaceLow',
  'onDailySummary',
] as const satisfies readonly NotificationTrigger[];

type DownloadTrigger = (typeof DOWNLOAD_TRIGGERS)[number];

const DOWNLOAD_TRIGGER_LABELS: Record<DownloadTrigger, string> = {
  get onDownloadStalled() {
    return t('settings.notifications.downloadStalled');
  },
  get onDownloadRejected() {
    return t('settings.notifications.downloadRejected');
  },
  get onImportProblem() {
    return t('settings.notifications.importProblem');
  },
  get onDownloadRecovered() {
    return t('settings.notifications.downloadRecovered');
  },
  get onKillSwitch() {
    return t('settings.notifications.killSwitchEngaged');
  },
  get onKillSwitchResumed() {
    return t('settings.notifications.killSwitchResumed');
  },
  get onDiskSpaceLow() {
    return t('settings.notifications.diskSpaceLow');
  },
  get onDailySummary() {
    return t('settings.notifications.dailySummary');
  },
};

export function downloadTriggerLabel(flag: DownloadTrigger): string {
  return DOWNLOAD_TRIGGER_LABELS[flag];
}

/** Podcast triggers (feature `podcasts`), in display order. */
export const PODCAST_TRIGGERS = ['onPodcastEpisodes', 'onPodcastDownload'] as const satisfies readonly NotificationTrigger[];

type PodcastTrigger = (typeof PODCAST_TRIGGERS)[number];

const PODCAST_TRIGGER_LABELS: Record<PodcastTrigger, string> = {
  get onPodcastEpisodes() {
    return t('settings.notifications.podcastEpisodes');
  },
  get onPodcastDownload() {
    return t('settings.notifications.podcastDownload');
  },
};

export function podcastTriggerLabel(flag: PodcastTrigger): string {
  return PODCAST_TRIGGER_LABELS[flag];
}

/**
 * Triggers of `list` the agent supports: a `supportsOn*` flag decides when the source carries
 * one; otherwise the trigger shows when the source has the boolean at all.
 */
function supportedTriggers<T extends NotificationTrigger>(list: readonly T[], source: Record<string, unknown>): T[] {
  return list.filter((item) => {
    const support = source[supportFlagFor(item)];
    return typeof support === 'boolean' ? support : typeof source[item] === 'boolean';
  });
}

/** Request/issue triggers the agent supports. */
export function supportedRequestTriggers(source: Record<string, unknown>): Array<(typeof REQUEST_TRIGGERS)[number]> {
  return supportedTriggers(REQUEST_TRIGGERS, source);
}

/** Download-problem and summary triggers the agent supports. */
export function supportedDownloadTriggers(source: Record<string, unknown>): DownloadTrigger[] {
  return supportedTriggers(DOWNLOAD_TRIGGERS, source);
}

/** Podcast triggers the agent supports. */
export function supportedPodcastTriggers(source: Record<string, unknown>): PodcastTrigger[] {
  return supportedTriggers(PODCAST_TRIGGERS, source);
}

export type NotificationsTab = 'rules' | 'services' | 'templates';
const TABS: readonly NotificationsTab[] = ['rules', 'services', 'templates'];

/** The tab named by `?tab=` (Notifications when absent or unknown). */
export function tabOf(raw: unknown): NotificationsTab {
  return TABS.includes(raw as NotificationsTab) ? (raw as NotificationsTab) : 'rules';
}

function useTabParam(): [NotificationsTab, (next: NotificationsTab) => void] {
  const raw = useRouterState({ select: (s) => (s.location.search as Record<string, unknown>).tab });
  const navigate = useNavigate();
  const set = useCallback(
    (next: NotificationsTab) => {
      // A list search belongs to one tab: switching drops it.
      void navigate({ to: '.', replace: true, search: () => (next === 'rules' ? {} : { tab: next }) } as unknown as Parameters<typeof navigate>[0]);
    },
    [navigate],
  );
  return [tabOf(raw), set];
}

export function NotificationsPage() {
  const [tab, setTab] = useTabParam();
  const [addingRule, setAddingRule] = useState(false);
  const [addingService, setAddingService] = useState(false);

  return (
    <SettingsPage
      title={t('common.notifications')}
      description={t('notify.page.description')}
      actions={
        tab === 'rules' ? (
          <Button variant="primary" onClick={() => setAddingRule(true)}>
            {t('notify.rules.add')}
          </Button>
        ) : tab === 'services' ? (
          <Button variant="primary" onClick={() => setAddingService(true)}>
            {t('notify.services.add')}
          </Button>
        ) : undefined
      }
    >
      <Tabs
        aria-label={t('notify.page.sections')}
        value={tab}
        onChange={(next) => setTab(tabOf(next))}
        className="al-notify-page-tabs"
        tabs={[
          {
            id: 'rules',
            label: t('notify.page.rules'),
            content: (
              <>
                <RulesTab adding={addingRule} onAddingChange={setAddingRule} />
                <AlertSettingsSection />
                {/* The Arclight Admin app: pairing code and every user's paired phones (remove, send a test). */}
                <SettingsSection label={t('settings.notifications.mobileApp')}>
                  <MobileAppSection all />
                </SettingsSection>
              </>
            ),
          },
          { id: 'services', label: t('notify.page.services'), content: <ServicesTab adding={addingService} onAddingChange={setAddingService} /> },
          { id: 'templates', label: t('notify.page.templates'), content: <TemplatesTab /> },
        ]}
      />
    </SettingsPage>
  );
}
