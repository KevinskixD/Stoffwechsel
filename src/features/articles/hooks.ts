import { useFirestoreQuery } from '../../shared/hooks/useFirestoreQuery'
import type { Article } from '../../types/article'
import type { ActiveStatus } from '../../shared/utils/activeStatus'
import { articlesQuery } from './api'

export function useArticles(status: boolean | ActiveStatus) {
  return useFirestoreQuery<Article>(() => articlesQuery(status), [status])
}
