import { Button } from '../../../arclight/index.js';
import { useAuth } from '../../../auth/auth-context.js';
import { useToast } from '../../../components/toast.js';
import { useCompactionSearch } from '../../../hooks/compaction.js';
import { t } from '../../../i18n/index.js';

/**
 * "Find smaller copy" on a movie or series page (admins): a compaction search for every file of
 * the item that is a candidate (docs/using/compaction.md). Runs as a CompactionSearch job.
 */
export function CompactionSearchButton({ target }: { target: { movieId: number } | { seriesId: number } }) {
  const { isAdmin } = useAuth();
  const search = useCompactionSearch();
  const toast = useToast();
  if (!isAdmin) return null;
  return (
    <Button
      loading={search.isPending}
      onClick={() =>
        search.mutate(target, {
          onSuccess: (job) =>
            toast.push(
              job.status === 'cancelled'
                ? { tone: 'warning', title: t('library.compaction.alreadyRunning') }
                : { tone: 'info', title: t('library.compaction.searchStarted'), message: t('library.compaction.itemSearchHint') },
            ),
        })
      }
    >
      {t('library.compaction.findSmallerCopy')}
    </Button>
  );
}
