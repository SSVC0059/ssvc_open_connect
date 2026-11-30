import type { PageLoad } from './$types';

/** `title` выводит статусбар: без него там остаётся имя приложения. */
export const load = (async () => {
	return {
		title: 'Система'
	};
}) satisfies PageLoad;
