/**
 * Embedded unit tests: применение секции VK из профиля не затирает
 * сохранённые настройки устройства (/config/vk.json).
 */
#include <unity.h>
#include <Arduino.h>
#include <ArduinoJson.h>
#include "core/StatefulServices/VkSettingsService/VkSettingsService.h"

void setUp(void) {}
void tearDown(void) {}

void test_vk_profile_section_keeps_device_settings(void) {
    VkSettings settings;
    settings.accessToken = "vk1.a.saved-token";
    settings.apiVersion = "5.199";
    settings.groupId = "777";
    settings.peerId = "4242";
    settings.liveEnabled = true;
    settings.alertsEnabled = true;
    settings.summaryEnabled = false;
    settings.wallPostEnabled = true;

    JsonDocument doc;
    JsonObject profile = doc.to<JsonObject>();
    profile["access_token"] = "vk1.a.stale-token";
    profile["api_version"] = "5.50";
    profile["group_id"] = "555";
    profile["peer_id"] = "1111";
    profile["live_enabled"] = false;
    profile["alerts_enabled"] = false;
    profile["summary_enabled"] = true;
    profile["wall_post_enabled"] = false;

    TEST_ASSERT_TRUE(applyVkProfileSection(profile, settings));

    TEST_ASSERT_EQUAL_STRING("vk1.a.saved-token", settings.accessToken.c_str());
    TEST_ASSERT_EQUAL_STRING("5.199", settings.apiVersion.c_str());
    TEST_ASSERT_EQUAL_STRING("777", settings.groupId.c_str());
    TEST_ASSERT_EQUAL_STRING("4242", settings.peerId.c_str());
    TEST_ASSERT_TRUE(settings.liveEnabled);
    TEST_ASSERT_TRUE(settings.alertsEnabled);
    TEST_ASSERT_FALSE(settings.summaryEnabled);
    TEST_ASSERT_TRUE(settings.wallPostEnabled);
}

void test_vk_settings_api_update_still_applies(void) {
    VkSettings settings;

    JsonDocument doc;
    JsonObject body = doc.to<JsonObject>();
    body["access_token"] = "vk1.a.new-token";
    body["api_version"] = "5.199";
    body["group_id"] = "900";
    body["peer_id"] = "2000000001";
    body["live_enabled"] = false;
    body["alerts_enabled"] = true;
    body["summary_enabled"] = true;
    body["wall_post_enabled"] = true;

    TEST_ASSERT_EQUAL(StateUpdateResult::CHANGED, updateVkSettings(body, settings));
    TEST_ASSERT_EQUAL_STRING("vk1.a.new-token", settings.accessToken.c_str());
    TEST_ASSERT_EQUAL_STRING("5.199", settings.apiVersion.c_str());
    TEST_ASSERT_EQUAL_STRING("900", settings.groupId.c_str());
    TEST_ASSERT_EQUAL_STRING("2000000001", settings.peerId.c_str());
    TEST_ASSERT_FALSE(settings.liveEnabled);
    TEST_ASSERT_TRUE(settings.alertsEnabled);
    TEST_ASSERT_TRUE(settings.summaryEnabled);
    TEST_ASSERT_TRUE(settings.wallPostEnabled);
}

void setup() {
    delay(2000);
    UNITY_BEGIN();
    RUN_TEST(test_vk_profile_section_keeps_device_settings);
    RUN_TEST(test_vk_settings_api_update_still_applies);
    UNITY_END();
}

void loop() {}
