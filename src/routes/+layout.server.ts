import { currentView } from '$lib/server/data';

export const load = () => ({ view: currentView() });
