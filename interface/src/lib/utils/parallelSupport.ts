/**
 * Поддержка параллельного отбора конкретным контроллером.
 *
 * Признак берётся из ответа `/rest/settings`, а не из версии прошивки или
 * ветки (`late_heads` / `tails`): `SsvcSettings::fillSettings` пропускает
 * пустые кортежи, поэтому при отсутствии поддержки в ответе нет ни `parallel`,
 * ни `parallel_v1`, ни `parallel_v3`.
 *
 * Один предикат на два места — вкладку «Параллельный отбор» и пункт левого
 * меню: раньше вкладка проверяла поля сама, а меню всегда показывало пункт, и
 * на прошивке без параллельного отбора пункт вёл на скрытую вкладку.
 */
import type { SsvcSettings } from '$lib/types/ssvc';

/** Поля ответа, которые отдаёт только поддерживающий параллельный отбор контроллер. */
type ParallelCandidate = {
	parallel?: unknown;
	parallel_v1?: unknown;
	parallel_v3?: unknown;
};

/** Пара `[время открытия, период]`. */
function isPair(value: unknown): boolean {
	return Array.isArray(value) && value.length >= 2;
}

/**
 * Есть ли у контроллера параллельный отбор.
 *
 * `undefined`/`null` (настройки ещё не прочитаны) трактуются как «нет данных»:
 * вызывающий решает сам, скрывать ли пункт до ответа.
 */
export function hasParallelSettings(
	settings: SsvcSettings | ParallelCandidate | null | undefined
): boolean {
	if (!settings) return false;
	const candidate = settings as ParallelCandidate;
	return (
		isPair(candidate.parallel) ||
		isPair(candidate.parallel_v1) ||
		(Array.isArray(candidate.parallel_v3) && candidate.parallel_v3.length > 0)
	);
}
