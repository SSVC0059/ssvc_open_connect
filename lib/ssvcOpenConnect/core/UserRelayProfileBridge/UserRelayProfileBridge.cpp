#include "UserRelayProfileBridge.h"
#include "core/RelayRuleEngine/RelayRuleEngine.h"

UserRelayProfileBridge& UserRelayProfileBridge::instance() {
  static UserRelayProfileBridge inst;
  return inst;
}

void UserRelayProfileBridge::onProfileSave(JsonObject& dest) {
  RelayRuleEngine::getInstance().serializeToJson(dest);
}

bool UserRelayProfileBridge::onProfileApply(const JsonObject& src) {
  RelayRuleEngine::getInstance().loadRules(src);
  return true;
}
