/** How a pull request would land, as `corgi agent reviews merge <url> --plan --json` says it. */
export interface MergePlan {
    method: string;
    methods?: string[];
    base?: string;
    branch?: string;
    state?: string;
    blockers?: string[];
    waits?: boolean;
    queued?: boolean;
    deletesBranch?: boolean;
}

export interface MergeChoice {
    label: string;
    method: string;
    whenGreen: boolean;
}

export interface MergeAsk {
    message: string;
    detail: string;
    /** Empty when nothing can be done now: the message says why. */
    choices: MergeChoice[];
}

const VERB: Record<string, string> = { squash: 'Squash & merge', merge: 'Merge', rebase: 'Rebase & merge' };
const DOING: Record<string, string> = { squash: 'Squashing', merge: 'Merging', rebase: 'Rebasing' };

export const mergeVerb = (method?: string): string => VERB[method ?? ''] ?? 'Merge';
export const mergingWord = (method?: string): string => DOING[method ?? ''] ?? 'Merging';

/** What to ask before a merge: the way the repository picks first, then the other ways it allows. */
export function mergeAsk(plan: MergePlan, ref: string): MergeAsk {
    const route = `${plan.base || 'base'} ← ${plan.branch || 'branch'}`;
    const methods = [plan.method, ...(plan.methods ?? []).filter((m) => m !== plan.method)].filter(Boolean);
    const blockers = plan.blockers ?? [];
    const after = plan.deletesBranch ? ' The branch is deleted after the merge.' : '';
    if (plan.state === 'merged') {
        return { message: `${ref} is already merged.`, detail: route, choices: [] };
    }
    if (plan.queued) {
        return { message: `${ref} merges by itself when the checks pass.`, detail: route, choices: [] };
    }
    if (blockers.length === 0) {
        return {
            message: `${mergeVerb(plan.method)} ${ref}?`,
            detail: `${route}.${after}`,
            choices: methods.map((m) => ({ label: mergeVerb(m), method: m, whenGreen: false })),
        };
    }
    const why = `In the way: ${blockers.join('; ')}.`;
    if (plan.waits) {
        return {
            message: `${ref} cannot merge yet.`,
            detail: `${route}. ${why} The forge can merge it once the checks pass.${after}`,
            choices: [{ label: 'Merge when checks pass', method: plan.method, whenGreen: true }],
        };
    }
    return { message: `${ref} cannot merge yet.`, detail: `${route}. ${why}`, choices: [] };
}

export function mergeArgs(link: string, choice: MergeChoice): string[] {
    const args = ['agent', 'reviews', 'merge', link, '--method', choice.method, '--from', 'vscode', '--json'];
    return choice.whenGreen ? [...args, '--when-green'] : args;
}

/** The steps an autopilot may take on a pull request, in the order `corgi agent reviews autopilot` knows them. */
export const PILOT_STEPS: { key: string; label: string; picked: boolean }[] = [
    { key: 'checks', label: 'Fix failing checks', picked: true },
    { key: 'conflicts', label: 'Resolve merge conflicts', picked: true },
    { key: 'comments', label: 'Answer review comments', picked: true },
    { key: 'update', label: 'Keep the branch up to date', picked: true },
    { key: 'ready', label: 'Mark ready for review', picked: false },
    { key: 'merge', label: 'Merge when ready', picked: false },
];

/** Nothing picked turns the autopilot off. */
export function autopilotArgs(link: string, steps: string[]): string[] {
    const how = steps.length ? ['--steps', steps.join(',')] : ['--off'];
    return ['agent', 'reviews', 'autopilot', link, ...how, '--from', 'vscode'];
}
