import { ReleaseSummary } from '../../models/release-notes'

export const UpstreamReleaseNotesUri =
  __RELEASE_CHANNEL__ === 'beta'
    ? 'https://desktop.github.com/release-notes/?env=beta'
    : 'https://desktop.github.com/release-notes/'

export const DesktopPlusReleaseNotesUri =
  'https://github.com/ViktorSMI/desktop-plus/releases/'

/** The Desktop Plus banner links to GitHub release notes. */
export async function generateReleaseSummary(): Promise<ReadonlyArray<ReleaseSummary> | null> {
  return null
}
