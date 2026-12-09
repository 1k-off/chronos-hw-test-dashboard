# Hardware validation

Result: **pending**

Scope: hardware_campaign

Devices: 5 available, 0 excluded.
Configuration restored: True. Firmware restored: True.

Build key: `esp_node_s/1.5.0.demo`
Result page: http://127.0.0.1:8787/results/esp_node_s%2F1.5.0.demo
Gate: `manuals_pending` (auto=PASS)

| Phase | PASS | FAIL | BLOCKED | INFRA_ERROR | NOT_APPLICABLE |
| --- | ---: | ---: | ---: | ---: | ---: |
| provisioning | 21 | 0 | 0 | 0 | 0 |
| tests | 5 | 0 | 0 | 0 | 0 |
| configuration_restoration | 16 | 0 | 0 | 0 | 0 |
| firmware_restoration | 5 | 0 | 0 | 0 | 0 |
| manual_qa | 0 | 0 | 0 | 0 | 1 |

## Excluded devices

None.

## Firmware

| Device | Before | Release | Candidate |
| --- | --- | --- | --- |
| 158812474185272 | 1.4.20.8315deb | 1.4.20.8315deb | 1.5.0.demo |
| 158812474185248 | 1.4.20.8315deb | 1.4.20.8315deb | 1.5.0.demo |
| 158812474185176 | 1.4.20.8315deb | 1.4.20.8315deb | 1.5.0.demo |
| 158812474185204 | 1.4.20.8315deb | 1.4.20.8315deb | 1.5.0.demo |
| 158812474185188 | 1.4.20.8315deb | 1.4.20.8315deb | 1.5.0.demo |

## Results

| Test | Result | Details |
| --- | --- | --- |
| bench_standby/before | PASS | 5 device(s) in standby |
| release/158812474185272 | PASS | cached dev tag 1.4.20.8315deb for esp32s3_spectre_node |
| firmware_install/158812474185272 | PASS | candidate firmware version verified (1.5.0.demo) |
| firmware_restore/158812474185272 | PASS | restoration release firmware version verified |

### Manual QA

| Test | Required | Result | Details |
| --- | --- | --- | --- |
| manual/visual_led_pattern | yes | pending | Confirm RGB status pattern on bench node #1 |
| manual/button_reset_recovery | yes | pending | Hold reset 5s; node rejoins MQTT within 30s |
| manual/rf_smoke_optional | no | pending | Optional RF sniff — not required for gate |
