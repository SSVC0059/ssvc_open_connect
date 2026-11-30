/**
 * Читаемое имя этапа процесса по ключу из телеметрии.
 *
 * Один словарь на все экраны: строку этапа показывают телеметрия, строка
 * состояния и сводка профиля, и они не должны расходиться в формулировках.
 */
export function getStageDescription(stage: string): string {
	switch (stage) {
		case 'waiting':
			return 'Дежурный режим';
		case 'tp1_waiting':
			return 'Ожидание нагрева колонны';
		case 'delayed_start':
			return 'Стабилизация колонны';
		case 'heads':
			return 'Отбор голов';
		case 'late_heads':
			return 'Отбор подголовников';
		case 'hearts':
			return 'Отбор тела';
		case 'tails':
			return 'Отбор хвостов';
		default:
			return 'Ожидание получения данных';
	}
}
