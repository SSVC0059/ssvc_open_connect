import IconIn from '~icons/tabler/login-2';
import IconOut from '~icons/tabler/logout';
import Wind from '~icons/tabler/wind';
import Unknown from '~icons/tabler/help-circle';
import Trash from '~icons/tabler/trash';

export function getZoneDescription(zone: string): string {
	switch (zone) {
		case 'unknown':
			return 'Не назначен';
		case 'inlet_water':
			return 'Входящая вода';
		case 'outlet_water':
			return 'Исходящая вода';
		case 'act':
			return 'Трубка связи с атмосферой';
		case 'tank':
			return 'Куб';
		case 'outdoor':
			return 'Атмосфера';
		case 'deleted':
			return 'удаленные';
		// Приёмные ёмкости — зоны прошивки для датчиков уровня XKC-25
		// (`SensorZone::RECEIVER_TANK_1…3`). Без этих case'ов ключ попадал в
		// «не известная», и на экране висело сырое `receiver_tank_1`.
		case 'receiver_tank_1':
			return 'Приёмная ёмкость 1';
		case 'receiver_tank_2':
			return 'Приёмная ёмкость 2';
		case 'receiver_tank_3':
			return 'Приёмная ёмкость 3';
		default:
			return `не известная`;
	}
}

// Available zones (you might want to fetch these from API)
export const availableZones = [
	{ value: 'inlet_water', label: 'Входящая вода' },
	{ value: 'outlet_water', label: 'Исходящая вода' },
	{ value: 'act', label: 'Трубка связи с атмосферой' },
	{ value: 'tank', label: 'Куб' },
	{ value: 'unknown', label: 'Неизвестная зона' }
];

export function getZoneComponent(zone: string) {
	switch (zone) {
		case 'unknown':
			return Unknown;
		case 'inlet_water':
			return IconIn;
		case 'outlet_water':
			return IconOut;
		case 'act':
			return Wind;
		case 'deleted':
			return Trash;
		default:
			return Unknown;
	}
}
