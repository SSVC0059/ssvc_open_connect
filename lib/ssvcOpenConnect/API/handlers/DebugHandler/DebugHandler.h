#ifndef SSVC_OPEN_CONNECT_DEBUG_HANDLER_H
#define SSVC_OPEN_CONNECT_DEBUG_HANDLER_H

#include <ESPAsyncWebServer.h>
#include <SecurityManager.h>

class DebugHandler {
public:
    static void registerHandlers(AsyncWebServer& server, SecurityManager* securityManager);

private:
    static void getStatus(AsyncWebServerRequest* request);
    static void getLog(AsyncWebServerRequest* request);
    static void downloadLog(AsyncWebServerRequest* request);
    static void clearLog(AsyncWebServerRequest* request);
    static void getReport(AsyncWebServerRequest* request);
    static void getBundle(AsyncWebServerRequest* request);

    static void sendLog(AsyncWebServerRequest* request, bool download);
    static void sendReport(AsyncWebServerRequest* request, bool download);
    static void sendBundle(AsyncWebServerRequest* request, bool download);
};

#endif // SSVC_OPEN_CONNECT_DEBUG_HANDLER_H
