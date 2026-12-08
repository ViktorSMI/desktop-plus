import * as React from 'react'

import { Progress } from '../../models/progress'
import { Repository } from '../../models/repository'
import { IAheadBehind } from '../../models/branch'
import { TipState } from '../../models/tip'
import { FetchType } from '../../models/fetch'
import { Resizable } from '../resizable'

import { Dispatcher } from '../dispatcher'
import {
  Octicon,
  OcticonSymbol,
  OcticonSymbolVariant,
  syncClockwise,
} from '../octicons'
import * as octicons from '../octicons/octicons.generated'
import { RelativeTime } from '../relative-time'

import { ToolbarButton, ToolbarButtonStyle } from './button'
import classNames from 'classnames'
import {
  DropdownState,
  IToolbarDropdownProps,
  ToolbarDropdown,
  ToolbarDropdownStyle,
} from './dropdown'
import { FoldoutType, IConstrainedValue } from '../../lib/app-state'
import { ForcePushBranchState } from '../../lib/rebase'
import { PushPullButtonDropDown } from './push-pull-button-dropdown'
import { AriaLiveContainer } from '../accessibility/aria-live-container'
import { assertNever } from '../../lib/fatal-error'
import { GitHubRepository } from '../../models/github-repository'
import { getForgejoName } from '../../lib/forgejo-name'
import { formatCompactNumber } from '../../lib/format-number'
import { showContextualMenu } from '../../lib/menu-item'
import { PopupType } from '../../models/popup'

export const DropdownItemClassName = 'push-pull-dropdown-item'

interface IPushPullButtonProps {
  /**
   * The ahead/behind count for the current branch. If null, it indicates the
   * branch doesn't have an upstream.
   */
  readonly aheadBehind: IAheadBehind | null

  /** The name of the remote. */
  readonly remoteName: string | null

  /** Is a push/pull/fetch in progress? */
  readonly networkActionInProgress: boolean
  readonly disabled?: boolean

  /** Use the normal toolbar button to synchronize the two configured remotes. */
  readonly syncRemotes: boolean

  /** The date of the last fetch. */
  readonly lastFetched: Date | null

  /** Progress information associated with the current operation */
  readonly progress: Progress | null

  /** The global dispatcher, to invoke repository operations. */
  readonly dispatcher: Dispatcher

  /** The current repository */
  readonly repository: Repository

  /**
   * Indicate whether the current branch is valid, unborn or detached HEAD
   *
   * Used for setting the enabled/disabled and the description text.
   */
  readonly tipState: TipState

  /** Has the user configured pull.rebase to anything? */
  readonly pullWithRebase?: boolean

  /** Is the detached HEAD state related to a rebase or not? */
  readonly rebaseInProgress: boolean

  /** Legacy rewrite state; ordinary actions depend only on ahead/behind. */
  readonly forcePushBranchState: ForcePushBranchState

  /** Whether this component should show its onboarding tutorial nudge arrow */
  readonly shouldNudge: boolean

  /**
   * The number of tags that would get pushed if the user performed a push.
   */
  readonly numTagsToPush: number

  /** Whether or not the push-pull dropdown is currently open */
  readonly isDropdownOpen: boolean

  /** Whether the dropdown will trap focus or not. Defaults to true.
   *
   * Example of usage: If a dropdown is open and then a dialog subsequently, the
   * focus trap logic will stop propagation of the focus event to the dialog.
   * Thus, we want to disable this when dialogs are open since they will be
   * using the dialog focus management.
   */
  readonly enableFocusTrap: boolean

  /** The width of the resizable push/pull button, as derived from AppState. */
  readonly pushPullButtonWidth: IConstrainedValue

  /**
   * An event handler for when the drop down is opened, or closed, by a pointer
   * event or by pressing the space or enter key while focused.
   *
   * @param state    - The new state of the drop down
   */
  readonly onDropdownStateChanged: (state: DropdownState) => void
}

type ActionInProgress = 'push' | 'pull' | 'fetch'

interface IPushPullButtonState {
  readonly screenReaderStateMessage: string | null
  readonly actionInProgress: ActionInProgress | null
}

export enum DropdownItemType {
  Fetch = 'fetch',
  ResetAndPull = 'reset-and-pull',
}

export type DropdownItem = {
  readonly title: string
  readonly description: string | JSX.Element
  readonly action: () => void
  readonly icon: OcticonSymbol
}

function renderAheadBehind(aheadBehind: IAheadBehind, numTagsToPush: number) {
  const { ahead, behind } = aheadBehind
  if (ahead === 0 && behind === 0 && numTagsToPush === 0) {
    return null
  }

  const content = new Array<JSX.Element>()
  if (ahead > 0 || numTagsToPush > 0) {
    content.push(
      <span key="ahead">
        {formatCompactNumber(ahead + numTagsToPush)}
        <Octicon symbol={octicons.arrowUp} />
      </span>
    )
  }

  if (behind > 0) {
    content.push(
      <span key="behind">
        {formatCompactNumber(behind)}
        <Octicon symbol={octicons.arrowDown} />
      </span>
    )
  }

  return <div className="ahead-behind">{content}</div>
}

function renderLastFetched(lastFetched: Date | null): JSX.Element | string {
  if (lastFetched) {
    return (
      <span>
        Last fetched <RelativeTime date={lastFetched} />
      </span>
    )
  } else {
    return 'Never fetched'
  }
}

/**
 * A "double arrow" pointing down for force pull, which is not currently an Octicon in the `octicons` package.
 */
export const resetAndPullIcon: OcticonSymbolVariant = {
  w: 10,
  h: 16,
  p: [
    'M0 10a.75.75 0 0 1 .974-.714L4.469 12.78a.75.75 0 0 0 1.06 0l3.478-3.478a.75.75 ' +
      '0 0 1 .772 1.228L5.53 14.78a.75.75 0 0 1-1.06 0L.22 10.53A.75.75 0 0 1 0 ' +
      '10zm0-3a.75.75 0 0 1 1.28-.53l2.97 2.97V2a.75.75 0 1 1 1.5 0v7.44l2.97-2.97a.75.75 ' +
      '0 0 1 1.06 1.06L5.53 11.78a.75.75 0 0 1-1.06 0L.22 7.53A.75.75 0 0 1 0 7z',
  ],
}

/**
 * A button which pushes, pulls, or updates depending on the state of the
 * repository.
 */
export class PushPullButton extends React.Component<
  IPushPullButtonProps,
  IPushPullButtonState
> {
  public constructor(props: IPushPullButtonProps) {
    super(props)
    this.state = {
      screenReaderStateMessage: null,
      actionInProgress: null,
    }
  }

  public componentDidUpdate(prevProps: IPushPullButtonProps) {
    const progressChanged =
      (this.props.progress !== null && prevProps.progress == null) ||
      this.props.progress?.title !== prevProps.progress?.title

    const progressComplete =
      this.props.progress === null && prevProps.progress !== null

    if (progressChanged) {
      this.setScreenReaderLoadingStateMessage()
    }

    if (progressComplete) {
      this.setState({
        screenReaderStateMessage: `${
          this.state.actionInProgress ?? 'Pull, push, or fetch'
        } complete`,
        actionInProgress: null,
      })
    }
  }

  private isPullPushFetchProgress(kind: string): kind is ActionInProgress {
    return kind === 'push' || kind === 'pull' || kind === 'fetch'
  }

  private setScreenReaderLoadingStateMessage() {
    const { progress } = this.props

    if (progress === null) {
      return
    }

    const { description, title, kind } = progress
    const screenReaderStateMessage = `${title} ${description ?? 'Hang on…'}`
    const actionInProgress: ActionInProgress | null =
      this.state.actionInProgress === null && this.isPullPushFetchProgress(kind)
        ? kind
        : this.state.actionInProgress

    this.setState({ screenReaderStateMessage, actionInProgress })
  }

  /** The common props for all button states */
  private defaultButtonProps() {
    return {
      className: 'push-pull-button',
      style: ToolbarButtonStyle.Subtitle,
      onContextMenu: this.onContextMenu,
    }
  }

  /** The common props for all dropdown states */
  private defaultDropdownProps(): Omit<
    IToolbarDropdownProps,
    'dropdownContentRenderer'
  > {
    return {
      buttonClassName: 'push-pull-button',
      style: ToolbarButtonStyle.Subtitle,
      dropdownStyle: ToolbarDropdownStyle.MultiOption,
      ariaLabel: 'Push, pull, fetch options',
      dropdownState: this.props.isDropdownOpen ? 'open' : 'closed',
      enableFocusTrap: this.props.enableFocusTrap,
      onDropdownStateChanged: this.props.onDropdownStateChanged,
      onContextMenu: this.onContextMenu,
    }
  }

  private onContextMenu = async (
    event: React.MouseEvent<HTMLButtonElement>
  ) => {
    event.preventDefault()

    const { dispatcher, repository, tipState, remoteName } = this.props
    if (tipState !== TipState.Valid || remoteName === null) {
      return
    }

    const remotes = await dispatcher.getRemotes(repository)
    if (remotes.length < 2) {
      return
    }

    showContextualMenu([
      {
        label: __DARWIN__ ? 'Push to Other Remote…' : 'Push to other remote…',
        action: () => {
          this.closeDropdown()
          dispatcher.showPopup({
            type: PopupType.PushToRemote,
            repository,
            remotes,
          })
        },
      },
    ])
  }

  private closeDropdown() {
    this.props.dispatcher.closeFoldout(FoldoutType.PushPull)
  }

  private push = () => {
    this.closeDropdown()
    this.props.dispatcher.push(this.props.repository)
  }

  private syncRemotes = () => {
    this.closeDropdown()
    this.props.dispatcher.syncRemotes(this.props.repository)
  }

  private resetAndPull = () => {
    this.closeDropdown()
    this.props.dispatcher.resetAndPull(this.props.repository)
  }

  private pull = () => {
    this.closeDropdown()
    this.props.dispatcher.pull(this.props.repository)
  }

  private fetch = () => {
    this.closeDropdown()

    this.props.dispatcher.fetch(
      this.props.repository,
      FetchType.UserInitiatedTask
    )
  }

  /**
   * Handler called when the width of the push/pull button has changed
   * through an explicit resize event to the given width.
   *
   * @param width The new width of resizable button.
   */
  private onResize = (width: number) => {
    this.props.dispatcher.setPushPullButtonWidth(width)
  }

  /**
   * Handler called when the resizable push/pull button has been
   * asked to restore its original width.
   */
  private onReset = () => {
    this.props.dispatcher.resetPushPullButtonWidth()
  }

  private getDropdownContentRenderer(
    itemTypes: ReadonlyArray<DropdownItemType>
  ) {
    return () => {
      return (
        <PushPullButtonDropDown
          itemTypes={itemTypes}
          remoteName={this.props.remoteName}
          fetch={this.fetch}
          resetAndPull={this.resetAndPull}
        />
      )
    }
  }

  public render() {
    return (
      <>
        <Resizable
          width={this.props.pushPullButtonWidth.value}
          onReset={this.onReset}
          onResize={this.onResize}
          maximumWidth={this.props.pushPullButtonWidth.max}
          minimumWidth={this.props.pushPullButtonWidth.min}
          description="Push pull button"
        >
          {this.renderButton()}
          <span id="push-pull-button-state">
            <AriaLiveContainer message={this.state.screenReaderStateMessage} />
          </span>
        </Resizable>
      </>
    )
  }

  private renderButton() {
    if (this.props.disabled) {
      return (
        <ToolbarButton
          {...this.defaultButtonProps()}
          icon={octicons.gitCommit}
          title="Local commit run"
          description="Finish or cancel before syncing"
          disabled={true}
        />
      )
    }
    const {
      progress,
      networkActionInProgress,
      aheadBehind,
      numTagsToPush,
      remoteName,
      repository,
      tipState,
      rebaseInProgress,
      lastFetched,
      pullWithRebase,
    } = this.props

    if (progress !== null) {
      return this.progressButton(progress, networkActionInProgress)
    }

    if (
      this.props.syncRemotes &&
      tipState === TipState.Valid &&
      remoteName !== null
    ) {
      return this.syncRemotesButton()
    }

    if (remoteName === null) {
      return this.publishRepositoryButton(this.push)
    }

    if (tipState === TipState.Unborn) {
      return this.fetchButton(remoteName, lastFetched, this.fetch)
    }

    if (tipState === TipState.Detached) {
      return this.detachedHeadButton(rebaseInProgress)
    }

    if (aheadBehind === null) {
      return this.publishBranchButton(
        repository.gitHubRepository,
        this.push,
        this.props.shouldNudge
      )
    }

    const { ahead, behind } = aheadBehind

    if (ahead === 0 && behind === 0 && numTagsToPush === 0) {
      return this.fetchButton(remoteName, lastFetched, this.fetch)
    }

    // Reconcile any divergence through the normal Pull path (merge/rebase
    // according to Git configuration), including previously rewritten commits.
    // Neither the rewrite hint nor this habitual click can request a force push.
    if (behind > 0) {
      return this.pullButton(
        remoteName,
        aheadBehind,
        numTagsToPush,
        lastFetched,
        pullWithRebase || false,
        this.pull
      )
    }

    return this.pushButton(
      remoteName,
      aheadBehind,
      numTagsToPush,
      lastFetched,
      this.push
    )
  }

  private syncRemotesButton() {
    return (
      <ToolbarButton
        {...this.defaultButtonProps()}
        title="Sync remotes"
        description="Fetch and synchronize both remotes"
        icon={syncClockwise}
        onClick={this.syncRemotes}
      />
    )
  }

  private progressButton(progress: Progress, networkActionInProgress: boolean) {
    return (
      <ToolbarButton
        {...this.defaultButtonProps()}
        title={progress.title}
        description={progress.description || 'Hang on…'}
        progressValue={progress.value}
        icon={syncClockwise}
        iconClassName={networkActionInProgress ? 'spin' : ''}
        tooltip={progress.description}
        disabled={true}
      />
    )
  }

  private publishRepositoryButton(onClick: () => void) {
    return (
      <ToolbarButton
        {...this.defaultButtonProps()}
        title="Publish repository"
        description="Publish this repository to GitHub"
        className="push-pull-button"
        icon={octicons.upload}
        style={ToolbarButtonStyle.Subtitle}
        onClick={onClick}
      />
    )
  }

  private detachedHeadButton(rebaseInProgress: boolean) {
    const description = rebaseInProgress
      ? 'Rebase in progress'
      : 'Cannot publish detached HEAD'

    return (
      <ToolbarButton
        {...this.defaultButtonProps()}
        title="Publish branch"
        description={description}
        icon={octicons.upload}
        disabled={true}
      />
    )
  }

  private publishBranchButton(
    gitHubRepository: GitHubRepository | null,
    onClick: () => void,
    shouldNudge: boolean
  ) {
    const description =
      'Publish this branch ' + this.getToRemoteLabel(gitHubRepository)

    const className = classNames(
      this.defaultDropdownProps().className,
      'nudge-arrow',
      {
        'nudge-arrow-up': shouldNudge,
      }
    )

    return (
      <ToolbarDropdown
        {...this.defaultDropdownProps()}
        title="Publish branch"
        description={description}
        icon={octicons.upload}
        onClick={onClick}
        className={className}
        dropdownContentRenderer={this.getDropdownContentRenderer([
          DropdownItemType.Fetch,
        ])}
      />
    )
  }

  private getToRemoteLabel(gitHubRepository: GitHubRepository | null) {
    if (gitHubRepository === null) {
      return 'to the remote'
    }

    switch (gitHubRepository.type) {
      case 'github':
        return 'to GitHub'
      case 'bitbucket':
        return 'to Bitbucket'
      case 'gitlab':
        return 'to GitLab'
      case 'forgejo':
        return `to ${getForgejoName(gitHubRepository.endpoint)}`
      case 'gitea':
        return 'to Gitea'
      default:
        assertNever(
          gitHubRepository.type,
          `Unknown repo type: ${gitHubRepository.type}`
        )
    }
  }

  private fetchButton(
    remoteName: string,
    lastFetched: Date | null,
    onClick: () => void
  ) {
    const title = `Fetch ${remoteName}`
    return (
      <ToolbarButton
        {...this.defaultButtonProps()}
        title={title}
        description={renderLastFetched(lastFetched)}
        icon={syncClockwise}
        onClick={onClick}
      />
    )
  }

  private pullButton(
    remoteName: string,
    aheadBehind: IAheadBehind,
    numTagsToPush: number,
    lastFetched: Date | null,
    pullWithRebase: boolean,
    onClick: () => void
  ) {
    const title = pullWithRebase
      ? `Pull ${remoteName} with rebase`
      : `Pull ${remoteName}`

    const dropdownItemTypes = [DropdownItemType.Fetch]

    if (aheadBehind.ahead > 0) {
      dropdownItemTypes.push(DropdownItemType.ResetAndPull)
    }

    return (
      <ToolbarDropdown
        {...this.defaultDropdownProps()}
        title={title}
        description={renderLastFetched(lastFetched)}
        icon={octicons.arrowDown}
        onClick={onClick}
        dropdownContentRenderer={this.getDropdownContentRenderer(
          dropdownItemTypes
        )}
      >
        {renderAheadBehind(aheadBehind, numTagsToPush)}
      </ToolbarDropdown>
    )
  }

  private pushButton(
    remoteName: string,
    aheadBehind: IAheadBehind,
    numTagsToPush: number,
    lastFetched: Date | null,
    onClick: () => void
  ) {
    return (
      <ToolbarDropdown
        {...this.defaultDropdownProps()}
        title={`Push ${remoteName}`}
        description={renderLastFetched(lastFetched)}
        icon={octicons.arrowUp}
        onClick={onClick}
        dropdownContentRenderer={this.getDropdownContentRenderer([
          DropdownItemType.Fetch,
        ])}
      >
        {renderAheadBehind(aheadBehind, numTagsToPush)}
      </ToolbarDropdown>
    )
  }
}
