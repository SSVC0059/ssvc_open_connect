/**
 * Типы ответов /rest/debug/*. Поля соответствуют DiagnosticsReport.cpp;
 * необязательные — потому что компактный status не содержит config/tasks/log.text.
 */

export interface DebugFeatures {
	security?: boolean;
	mqtt?: boolean;
	ntp?: boolean;
	coredump?: boolean;
	analytics?: boolean;
	telegram_bot?: boolean;
	vk_bot?: boolean;
	diagnostics?: boolean;
	[key: string]: boolean | undefined;
}

export interface DebugFirmware {
	version: string;
	target: string;
	build_id?: string;
	build_date?: string;
	build_time?: string;
	sdk_version?: string;
	arduino_version?: string;
	chip_model?: string;
	chip_revision?: number;
	chip_cores?: number;
	cpu_freq_mhz?: number;
	flash_chip_size?: number;
	flash_chip_speed?: number;
	sketch_size?: number;
	free_sketch_space?: number;
	reset_reason?: string;
	reset_reason_code?: number;
	uptime_ms: number;
	epoch?: number;
	features?: DebugFeatures;
}

export interface DebugTaskInfo {
	name: string;
	state: string;
	priority: number;
	stack_high_water: number;
	number: number;
}

export interface DebugCoreDump {
	available: boolean;
	size?: number;
	address?: number;
}

export interface DebugSystemInfo {
	free_heap: number;
	min_free_heap: number;
	max_alloc_heap: number;
	total_heap: number;
	free_internal?: number;
	largest_internal_block?: number;
	psram_size?: number;
	free_psram?: number;
	used_psram?: number;
	largest_psram_block?: number;
	fs_total: number;
	fs_used: number;
	core_temp: number;
	core_dump?: DebugCoreDump;
	tasks?: DebugTaskInfo[];
	tasks_truncated?: boolean;
}

export interface DebugLogStats {
	installed: boolean;
	psram: boolean;
	entries: number;
	capacity: number;
	dropped: number;
	overwritten: number;
	pending_bytes: number;
	level: string;
	text?: string;
}

export interface DebugParseError {
	t_ms: number;
	age_ms: number;
	error: string;
	frame: string;
}

export interface DebugLinkEvent {
	t_ms: number;
	age_ms: number;
	lost: boolean;
	reason: string;
}

export interface DebugUartDiagnostics {
	link_state: string;
	error: boolean;
	rx_bytes: number;
	tx_bytes: number;
	frames_ok: number;
	parse_errors: number;
	silence_steps: number;
	silence_steps_blocked: number;
	link_lost: number;
	link_recovered: number;
	driver_errors: number;
	oversize_frames: number;
	frame_timeouts: number;
	partial_frame_drops: number;
	discarded_bytes: number;
	/** Пустые и пробельные строки, пропущенные между кадрами (не ошибки). */
	blank_lines: number;
	backlog_last: number;
	backlog_max: number;
	tx_commands: number;
	tx_write_failures: number;
	tx_drain_timeouts: number;
	current_error_counter: number;
	threshold: number;
	last_rx_age_ms: number;
	last_valid_frame_age_ms: number;
	last_parse_error_age_ms: number;
	last_link_lost_age_ms: number;
	last_link_recovered_age_ms: number;
	last_driver_error_age_ms: number;
	last_driver_error: number;
	last_parse_error?: DebugParseError;
	parse_error_history: DebugParseError[];
	link_events: DebugLinkEvent[];
	last_message?: string;
	last_response?: string;
	last_response_request?: string;
}

export interface DebugRssiSample {
	t_ms: number;
	age_ms: number;
	rssi: number;
}

export interface DebugDisconnectRecord {
	t_ms: number;
	age_ms: number;
	reason: number;
	reason_name: string;
	rssi: number;
	channel: number;
	ssid: string;
	bssid: string;
}

export interface DebugScanRecord {
	t_ms: number;
	age_ms: number;
	status: number;
	found: number;
}

export interface DebugApInfo {
	ssid: string;
	ip: string;
	stations: number;
}

export interface DebugWifiDiagnostics {
	status: string;
	mode: string;
	ssid: string;
	bssid: string;
	rssi: number;
	channel: number;
	ip: string;
	gateway: string;
	subnet: string;
	dns: string;
	hostname: string;
	mac: string;
	tx_power: number;
	last_channel: number;
	ap?: DebugApInfo;
	connect_count: number;
	disconnect_count: number;
	got_ip_count: number;
	lost_ip_count: number;
	scan_count: number;
	scan_fail_count: number;
	scan_empty_count: number;
	sta_start_count: number;
	sta_stop_count: number;
	ap_start_count: number;
	ap_stop_count: number;
	connected_since_ms: number;
	last_ip?: string;
	rssi_min?: number;
	rssi_max?: number;
	rssi_avg?: number;
	rssi_samples_count: number;
	rssi_history: DebugRssiSample[];
	last_disconnect?: DebugDisconnectRecord;
	disconnect_history: DebugDisconnectRecord[];
	scan_history: DebugScanRecord[];
}

export interface DebugCommandJournalEntry {
	id: number;
	command: string;
	state: string;
	queued_at_ms: number;
	started_at_ms: number;
	finished_at_ms: number;
	ok: number;
	reason?: string;
	parameters?: string;
}

export interface DebugCommandRejection {
	reason: string;
	feature?: string;
	device_api?: string;
	required_api?: string;
}

export interface DebugCommandDiagnostics {
	queue_depth: number;
	safety_queue_depth: number;
	accepted: number;
	rejected: number;
	done: number;
	timeout: number;
	sent: number;
	journal: DebugCommandJournalEntry[];
	last_rejection?: DebugCommandRejection;
}

export interface DebugLogTransfer {
	status: string;
	blocked: boolean;
	file_session: boolean;
	generation: number;
	process: number;
	total_chunks: number;
	received_chunks: number;
	data_bytes: number;
	last_activity_age_ms: number;
	file_name?: string;
	error?: string;
	files?: string[];
}

export interface DebugFault {
	role: string;
	address: number;
	code: number;
	code_name: string;
}

export interface DebugStatus {
	firmware: DebugFirmware;
	system: DebugSystemInfo;
	uart: DebugUartDiagnostics;
	wifi: DebugWifiDiagnostics;
	commands: DebugCommandDiagnostics;
	log_transfer: DebugLogTransfer;
	log: DebugLogStats;
	faults?: DebugFault[];
	notes?: string[];
}

export interface DebugReport extends DebugStatus {
	config?: {
		hardware?: Record<string, unknown>;
		ssvc?: Record<string, unknown>;
		network?: Record<string, unknown>;
	};
}
