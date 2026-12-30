import { lumaErrorWords, saveLumaBot } from './bot-actions'
import { createBotPanelSaver } from './bot-panel-save'

/** The one queue every change to a Bot goes through, from its panel or from the box. */
export const botSaver = createBotPanelSaver(saveLumaBot, lumaErrorWords)
