#ifndef SSVC_OPEN_CONNECT_SSVCSETTINGS_H
#define SSVC_OPEN_CONNECT_SSVCSETTINGS_H

/**
*   SSVC Open Connect
 *
 *   A firmware for ESP32 to interface with SSVC 0059 distillation controller
 *   via UART protocol. Features a responsive SvelteKit web interface for
 *   monitoring and controlling the distillation process.
 *   https://github.com/SSVC0059/ssvc_open_connect
 *
 *   Copyright (C) 2024 SSVC Open Connect Contributors
 *
 *   This software is independent and not affiliated with SSVC0059 company.
 *   All Rights Reserved. This software may be modified and distributed under
 *   the terms of the LGPL v3 license. See the LICENSE file for details.
 *
 *   Disclaimer: Use at your own risk. High voltage safety precautions required.
 **/


#include <Arduino.h>
#include <memory>
#include <mutex>
#include <string>
#include <core/SsvcConnector.h>
#include <core/SsvcCommandsQueue.h>
#include <core/SsvcApiCapabilities/SsvcApiCapabilities.h>
#include "core/profiles/IProfileObserver.h"

#include "core/StatefulServices/SensorDataService/SensorDataService.h"
#include <cstdlib>

#include "core/StatefulServices/OpenConnectSettingsService/ssvcMqttSettings.h"

// Класс настроек SsvcSettings
class SsvcSettings : public IProfileObserver
{
public:
    static SsvcSettings& init();

    void fillSettings(JsonVariant json) const;

    bool load(const std::string& json);

    /** true после первого успешно разобранного ответа GET_SETTINGS. */
    bool hasLoadedSettings() const;

    // --- Реализация контракта IProfileObserver ---
    const char* getProfileKey() const override { return "ssvcSettings"; }
    void onProfileSave(JsonObject& dest) override;
    bool onProfileApply(const JsonObject& src) override;

    // GETTERS

    // Получает время включения и период для голов.
    std::tuple<float, int> getHeads() const;

    // Получает время включения и период для тела.
    std::tuple<float, int> getHearts() const;

    // Получает время включения и период для поздних голов.
    std::tuple<float, int> getLateHeads() const;

    // Получает время включения и период для хвостов.
    std::tuple<float, int> getTails() const;

    // Получает пропускную способность клапанов.
    std::array<int, 3> getValveBw() const;

    // Получает значение гистерезиса.
    float getHysteresis() const;

    // Получает величину уменьшения скорости отбора.
    unsigned char getDecrement() const;

    // Получает значение для использования формулы (0=выкл, 1=вкл, 2=авто 92+).
    int getFormula() const;

    // Получает давление в кубе (мм рт. ст.).
    int getTank_mmhg() const;

    // Получает таймер для отбора голов.
    unsigned int getHeadsTimer() const;

    // Получает таймер для отбора подголовников.
    unsigned int getLateHeadsTimer() const;

    // Получает таймер для фиксации температуры отбора тела.
    unsigned int getHeartsTimer() const;

    // Получает время для отложенного пуска.
    unsigned int getStartDelay() const;

    // Получает температуру на ТД2 для завершения отбора тела.
    float getHeartsFinishTemp() const;

    // Получает начальную температуру для работы формулы.
    float getFormulaStartTemp() const;

    // Получает значение для звука (флаг для включения/выключения звуковых
    // сигналов).
    bool getSound() const;

    // Получает значение для давления (флаг для использования давления).
    bool getPressure() const;

    // Получает значение для инвертирования реле (флаг для инверсии реле).
    bool getRelayInverted() const;

    // Получает значение для автоматического старта реле (флаг для автоматического
    // старта).
    bool getRelayAutostart() const;

    // Получает значение для автозавершения (флаг для автоматического
    // возобновления).
    bool getAutoResume() const;

    // Получает значение для автоматического режима (флаг для включения
    // автоматического режима).
    bool getAutoMode() const;

    // Получает параметры для параллельного отбора (диапазон для параметра
    // параллели).
    std::tuple<float, int> getParallel() const;

    // Получает скорость параллельного отбора клапаном №1.
    std::tuple<float, int> getParallelV1() const;

    // Получает скорость параллельного отбора клапаном №3 для 4-х диапазонов.
    std::vector<std::tuple<float, float, int>> getParallelV3()  const;

    // Получает сдвиг температуры тела (может быть использован для калибровки).
    float getHeartsTempShift() const;

    // Получает паузу для тела (время паузы для тела).
    bool getHeartsPause() const;

    // Получает сдвиг температуры TP2.
    float getTp2Shift() const;

    // Получает сигнал управления TP1 (флаг для включения/выключения контроля
    // TP1).
    bool getSignalTp1Control() const;

    // Получает инвертированный сигнал (флаг для инверсии сигнала).
    bool getSignalInverted() const;

    // Получает контроль температуры TP1 (значение температуры для контроля TP1).
    float getTp1ControlTemp() const;

    // Получает начало контроля температуры TP1 (флаг для начала контроля TP1).
    bool getTp1ControlStart() const;

    // Получает время стабилизации (ограничение времени стабилизации).
    int getStabLimitTime() const;

    // Получает завершение стабилизации (ограничение завершения стабилизации).
    bool getStabLimitFinish() const;

    // Получает подсветку (состояние подсветки).
    std::string getBacklight() const;

    // Получает предекремент (0=выкл, 7=0.07, 13=0.13).
    int getPredec() const;

    // Получает значение для сброса и снижения (0=выкл, 1=вкл).
    int getExtendedHeads() const;

    // Получает температуру завершения отбора хвостов.
    float getTailsTemp() const;

    float getReleaseSpeed() const;

    // Получает температуру завершения отбора хвостов.
    int getReleaseTimeer() const;

    std::string getSsvcVersion() const;

    // Версия API устройства строкой ("1.7") — для отображения в REST и мессенджерах.
    std::string getSsvcApiVersion() const;

    // Код версии API: major * 100 + minor ("1.7" -> 107, "1.10" -> 110).
    // 0 означает «версия ещё неизвестна».
    int getSsvcApiVersionCode() const;

    // Доступна ли конкретная возможность API на подключённом устройстве.
    bool hasFeature(int feature) const;

    bool apiSsvcIsSupport() const;
    bool isSupportTails() const;

    // Доступен ли функционал «Сброс и снижение» (release_timer, release_speed,
    // heads_final). Есть только у прошивки с подголовниками (late_heads).
    bool isSupportRelease() const;

    /**
     * Принадлежит ли параметр SET ветке с хвостами (2.2.*).
     *
     * `tails`, `tails_temp`, `parallel_v1` и `parallel_v3` есть только
     * у 2.2.*; `late_heads`, `late_heads_timer`, `release_*`, `heads_final`,
     * `extended_heads` и `parallel` — только у 2.3.*. Общие параметры
     * возвращают false: они допустимы в обеих ветках.
     */
    static bool isTailsBranchSetParam(const std::string& key);

    /** Параметр SET известен только ветке 2.3.* (подголовники). */
    static bool isLateHeadsBranchSetParam(const std::string& key);

    /**
     * Можно ли записать поле через SET.
     *
     * Единый источник — обработчики PARAM_HANDLERS (SettingsSetterHandlers.cpp):
     * если в UART API появится SET для поля, достаточно добавить обработчик,
     * и проверки начнут пропускать его автоматически.
     */
    static bool isWritableSettingKey(const std::string& key);

    /** Поле возвращается GET_SETTINGS, но SET для него нет — справочное. */
    static bool isReadOnlySettingKey(const std::string& key);

    // SETTERS

    bool setSsvcVersion(std::string _ssvcVersion);

    // Версия принимается строкой: "1.10" нельзя приводить к float (получится 1.1).
    bool setSsvcApiVersion(const std::string& _ssvcApiVersion);

private:
    explicit SsvcSettings();

    /**
     * Снимок настроек для HTTP/диагностики и запись из телеметрии не должны
     * пересекаться: fillSettings обходит parallel_v3, а updateStateFromJson
     * может очищать/перестраивать его. Мьютекс защищает именно эти операции и
     * версии; builder-сеттеры остаются вне него (существующая модель вызовов).
     */
    mutable std::shared_ptr<std::mutex> _snapshotMutex =
        std::make_shared<std::mutex>();

    void updateStateFromJson(const JsonObject& src);

    /**
     * Отправить отличия настроек из JSON на контроллер.
     *
     * @return false, если SET не отправлены (режим только чтения, очередь
     *         команд недоступна или флаг включился во время отправки). При
     *         отказе локальный снимок возвращается к прежним значениям.
     */
    bool applySettingsToController(JsonVariant json);

    // Версии подисистем модуля ssvc
    std::string ssvcVersion;
    // Версия API хранится и строкой (для вывода), и целым кодом (для сравнений).
    std::string ssvcApiVersionText;
    int ssvcApiVersionCode = 0;
    bool isSupportApi = false;
    bool supportTails = false;

    // signed char или unsigned char.

    // Параметры присутствующие в обоих ветках
    std::tuple<float, int> heads = {0.0, 0}; // головы
    std::tuple<float, int> hearts = {0.0, 0.0}; // тело

    float heads_final = -1.0;
    float hyst = 0.0;
    unsigned char decrement = 0;
    int formula = 0; // формула: 0=выкл, 1=вкл, 2=авто 92+
    // UART API v1.10: tank_mmhg — целое число 0…50 мм рт. ст.
    int tank_mmhg = 0;
    unsigned int heads_timer = 0;
    // hearts_timer хранится в секундах (GET_SETTINGS), в SET уходит минутами.
    unsigned int hearts_timer = 0;
    // Задержка старта: канонически секунды (UART API), на экране — мин:сек.
    unsigned int start_delay = 0;
    float hearts_finish_temp = 0.0;
    float formula_start_temp = 0.0;
    std::array<int, 3> valve_bw{};

    // Дополнительно из JSON
    bool sound = false; // звук (флаг для включения/выключения звуковых сигналов)
    bool pressure = false; // давление (флаг для использования давления)
    bool relay_inverted = false; // инвертирование реле (флаг для инверсии реле)
    bool relay_autostart =
        false; // автоматический старт реле (флаг для автоматического старта)
    bool autoresume =
        false; // автозавершение (флаг для автоматического возобновления)
    bool auto_mode =
        false; // автоматический режим (флаг для включения автоматического режима)
    std::tuple<float, int> parallel = {
        0.0, 0
    }; // параллель (диапазон для параметра параллели)
    std::tuple<float, int> parallel_v1 = {
        0.0, 0
    }; // Скорость параллельного отбора клапаном №1
    std::vector<std::tuple<float, float, int>> parallel_v3; // Скорость параллельного отбора клапаном №3 для 4-х диапазонов
    float hearts_temp_shift =
        0.0; // сдвиг температуры тела (может быть использован для калибровки)
    bool hearts_pause = false; // пауза для тела (время паузы для тела)
    float tp2_shift = 0.0; // сдвиг температуры TP2
    bool tp_filter = false; // фильтр для температуры TP
    bool signal_tp1_control = false; // сигнал управления TP1 (флаг для
    // включения/выключения контроля TP1)
    bool signal_inverted =
        false; // инвертированный сигнал (флаг для инверсии сигнала)
    float tp1_control_temp =
        0.0; // контроль температуры TP1 (значение температуры для контроля TP1)
    bool tp1_control_start =
        false; // начало контроля температуры TP1 (флаг для начала контроля TP1)
    int stab_limit_time =
        0; // время стабилизации (ограничение времени стабилизации)
    bool stab_limit_finish =
        false; // завершение стабилизации (ограничение завершения стабилизации)
    std::string backlight; // подсветка (состояние подсветки)
    int predec = 0; // предекремент: 0=выкл, 7=0.07, 13=0.13
    int extended_heads = 0; // сброс и снижение: 0=выкл, 1=вкл

    //    Актуально в firmware 2.2.*
    std::tuple<float, int> tails = {-1.0, -1};
    float tails_temp = 0.0;

    //    Актуально в firmware 2.3.*
    std::tuple<float, int> late_heads = {-1.0, -1};
    unsigned int late_heads_timer = 0;
    float release_speed = -1.0;
    int release_timer = -1;

    std::string lastSettingsSrc;
    /**
     * Признак, что снимок настроек уже получен от контроллера. Нужен при
     * старте: активный профиль применяется только после VERSION и первого
     * GET_SETTINGS, иначе сравнение идёт с нулевым снимком, а версия API
     * ещё неизвестна и часть полей (formula=2, predec) отбрасывается.
     */
    bool _settingsLoaded = false;

    static SsvcSettings* _ssvcSettings;

    static bool is_tuple_empty(const std::tuple<float, int>& t)
    {
        return std::get<0>(t) == float{} && // Проверка float на 0.0f
            std::get<1>(t) == int{}; // Проверка int на 0
    }

public:
    // Метод для отображения данных (для тестирования)

    // Класс билдера
    class Builder
    {
    private:
        SsvcSettings& settings; // Ссылка на существующий экземпляр
        // Режим отправки. Либо накапливаем или шлем сразу.
        std::vector<String> _pendingCommands;
        bool _isBatchMode = false;            // Флаг: копим или шлем сразу
        // Поля SET, не ушедшие на устройство из-за его версии API.
        std::vector<std::string> _skippedCommands;
        // SET-пакеты, которые не удалось поставить в очередь команд.
        std::vector<std::string> _failedCommands;
        // Снимок состояния на начало batch-режима: при ошибке валидации
        // запроса настройки возвращаются к нему (сеттеры меняют singleton сразу).
        std::unique_ptr<SsvcSettings> _batchBackup;
    public:
        bool hasChanges = false;
        explicit Builder() : settings(SsvcSettings::init())
        {
        }

        /// Билдер поверх отдельной копии настроек: изменения не трогают
        /// общий снимок, пока отправка не подтверждена.
        explicit Builder(SsvcSettings& target) : settings(target)
        {
        }

        // Устанавливает настройки для "голов" (время включения и период).
        Builder& setHeads(float timeTurnOn, int period);

        // Устанавливает настройки для "сердец" (время включения и период).
        Builder& setHearts(float timeTurnOn, int period);

        // Устанавливает настройки для "поздних голов" (время включения и период).
        Builder& setLateHeads(float timeTurnOn, int period);

        // Устанавливает настройки для "хвостов" (время включения и период).
        Builder& setTails(float timeTurnOn, int period);

        // Устанавливает значение гистерезиса.
        Builder& setHysteresis(float _hyst);

        // Устанавливает величину уменьшения скорости отбора при "зелете"
        // температуры.
        Builder& setDecrement(unsigned char _decrement);

        // Включает или выключает использование формулы для снижения скорости
        // отбора. Значение: 0=выкл, 1=вкл, 2=авто 92+.
        Builder& formulaEnable(int val);

        // Устанавливает давление в кубе (мм рт. ст.) относительно атмосферного.
        Builder& setTank_mmhg(int _tank_mmhg);

        // Устанавливает таймер для отбора голов.
        Builder& setHeadsTimer(unsigned int _headsTimer);

        // Устанавливает таймер для отбора подголовников.
        Builder& setLateHeadsTimer(unsigned int _liteHeadsTimer);

    // Устанавливает таймер для фиксации температуры отбора тела.
    // Значение — секунды (как в GET_SETTINGS); в SET уходит целыми минутами.
    Builder& setHeartsTimer(unsigned int _heartsTimerSeconds);

        // Устанавливает завершение отбора хвостов (температура).
        Builder& setTailsTemp(float _tailsTemp);

        // Устанавливает время для отложенного пуска.
        Builder& setStartDelay(unsigned int _start_delay);

        // Устанавливает температуру на ТД2, при которой завершается отбор тела.
        Builder& setHeartsFinishTemp(float _heartsFinishTemp);

        // Устанавливает начальную температуру для начала работы формулы.
        Builder& setFormulaStartTemp(float _formulaStartTemp);

        // Устанавливает пропускную способность клапанов.
        Builder& setValveBw(int v1, int v2, int v3);

        Builder& setReleaseSpeed(float _release_speed);

        Builder& setReleaseTimer(int _release_timer);

        Builder& setHeadsFinal(float _heartsFinishTemp);

        Builder& setParallel(float timeTurnOn, int period);

        Builder& setParallelV1(float timeTurnOn, int period);

        Builder& setParallelV3(const std::vector<std::tuple<float, float, int>>& values);

        // Обработчики для установки оперативных параметров

        Builder& setStepTemp(float stepTemp);

        Builder& setStepHysteresis(float stepHysteresis);

        Builder& setStepSpeed(float timeTurnOn, int period);

        Builder& setStepDecrement(unsigned char _decrement);

        Builder& setStepTimer(unsigned int _timer);

        Builder& setTankPressureActual(float pressure);

        // Предекремент (0=выкл, 7=0.07, 13=0.13)
        Builder& setPredec(int val);

        // Сброс и снижение (0=выкл, 1=вкл)
        Builder& setExtendedHeads(int val);

        // Другие методы установки параметров...
        SsvcSettings build() const;

        void beginBatch() {
            _isBatchMode = true;
            _pendingCommands.clear();
            _skippedCommands.clear();
            {
                const std::lock_guard<std::mutex> lock(*settings._snapshotMutex);
                _batchBackup.reset(new SsvcSettings(settings));
            }
        }

        /// Отменяет незавершённый batch и восстанавливает состояние настроек.
        void cancelBatch() {
            if (_batchBackup) {
                const std::lock_guard<std::mutex> lock(*settings._snapshotMutex);
                static_cast<SsvcSettings&>(settings) = *_batchBackup;
                _batchBackup.reset();
            }
            _pendingCommands.clear();
            _isBatchMode = false;
        }

        /// Поля, отброшенные при последней отправке SET из-за версии API устройства.
        const std::vector<std::string>& skippedCommands() const { return _skippedCommands; }

        /// SET-пакеты, которые не попали в очередь команд при последней отправке.
        const std::vector<std::string>& failedCommands() const { return _failedCommands; }

        static void validateAndSetValues(float& timeTurnOn, int& period,
                                         float* targetTimeTurnOn,
                                         int* targetPeriod);

        /// Текущий период этапа голов, с (нужен для проверки release_speed/heads_final).
        int headsPeriod() const { return std::get<1>(settings.heads); }

        /// Отправляет накопленные SET на контроллер.
        /// @return false, если хотя бы один пакет не удалось поставить в очередь:
        ///         часть настроек могла уйти, но запись нельзя считать применённой.
        bool applySettings();
    };
};

#endif // SSVC_OPEN_CONNECT_SSVCSETTINGS_H
