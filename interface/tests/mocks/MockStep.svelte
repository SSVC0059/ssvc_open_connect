<script lang="ts">
	let { settings } = $props<{ settings: Record<string, unknown> | undefined }>();

	function changeSetting() {
		if (settings) settings.hyst = 1;
	}

	function changeReadonlySetting() {
		if (settings) settings.tp2_shift = 0.42;
	}
</script>

<div data-testid="mock-step">Step</div>
<button type="button" data-testid="mock-change" onclick={changeSetting}>change</button>
<button type="button" data-testid="mock-change-readonly" onclick={changeReadonlySetting}>
	change readonly
</button>
