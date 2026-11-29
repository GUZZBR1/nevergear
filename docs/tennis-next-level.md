# Tênis: próximo nível de motion capture e arbitragem

Data: 28 de novembro de 2026  
Base auditada: `8987a459b66d790867d18bd0ba46da59e2aa4ee8` (`origin/main`)  
Worktree: branch `feat/tennis-next-level`

Nota de reprodutibilidade: este clone não contém o objeto Git `6a50cdd` nem a branch local `tennis-swing-intensity`. A worktree reconstrói o blend 50/50 a partir da descrição do usuário; não foi possível comparar ou cherry-pickar o protótipo original.

## Decisão de desenho

O próximo salto deve transformar a pose corporal em **medidas de ação confiáveis**, sem tentar fazer uma webcam de 30 fps se passar por captura biomecânica de laboratório. O contato e o timing continuam mandando na direção fina. A trajetória do gesto acrescenta um viés de direção; a intensidade do gesto passa a influenciar também o saque; a trajetória vertical do punho pode comandar uma física arcade de spin. Essas entradas devem perder peso quando a pose ou a amostragem estiverem ruins.

O produto pode parecer muito mais responsivo sem afirmar que mede velocidade real de raquete, rotação anatômica exata ou spin físico em rpm. O alvo é uma leitura consistente para controle do jogo, calibrada por pessoa e explicável em sessão.

## Auditoria da base `8987a45`

| Área | Estado confirmado no código | Consequência |
|---|---|---|
| Potência no rally | `SwingDetector` converte o maior pulso lateral e ascendente, normalizado pela largura dos ombros, em `power01`, usando a faixa nomeada de 4–22 sw/s. O adjudicador usa esse valor para escolher velocidade de saída. | Bom sinal de intensidade relativa; pico subamostrado e filtrado não deve ser tratado como medida física precisa. |
| Potência no saque | `TennisGame.applyPlayerOutcome` substitui a trajetória adjudicada no saque. A velocidade escolhida é alternada pelo acerto dentro de `FAST_SERVE_MS` (±130 ms); o `power01` não escolhe a velocidade. | O saque descarta o principal sinal de intensidade já disponível. |
| Direção | `contactAdjudicator` transforma o erro temporal em `aimX`; não recebe vetor da trajetória do swing. | O timing segue como controle confiável e pode ganhar uma correção gestual pequena. |
| Spin | O adjudicador converte `verticalSpeed` em `outcome.spin`; `TennisGame` usa esse valor para o rótulo `TOPSPIN`/`SLICE`. `BallState` e o passo de física não carregam spin. | É feedback textual, sem efeito na curva ou no quique. |
| Saque e toss | O gesto de mão livre arma um toss virtual; o alvo ideal deriva de `TOSS_VY` e `SERVE_IDEAL_MS`. A trajetória do braço não personaliza essa janela. | Um toss observado pode ser ponto de referência, mas o pulso da mão não é a bola real depois da soltura. |
| Medidas por golpe | O evento carrega potência, altura, velocidade vertical, deslocamento e timestamps, mas não guarda uma medida de trajetória completa nem os motivos pelos quais um candidato foi descartado. | Falta evidência por sessão para afinar limiares e arbitragens. |

Leitura dos arquivos principais: [`SwingDetector`](../src/kinematics/swingDetector.ts), [`contactAdjudicator`](../src/games/tennis/contactAdjudicator.ts), [`TennisGame`](../src/games/tennis/TennisGame.ts) e [`ballistics`](../src/games/tennis/ballistics.ts).

## O que a evidência sustenta

| Achado | Evidência e confiança | Limite de interpretação |
|---|---|---|
| O toss participa da organização temporal e espacial do saque. | **Alta para a biomecânica; média para a nossa mecânica.** Em dez jogadores de alto nível, mudar o tempo de adução do braço do toss alterou altura e posição da bola, duração do saque, trajetória e precisão; a velocidade da raquete não mudou significativamente. O estudo usou captura de marcadores a 250 Hz. [Newton et al., 2025](https://pmc.ncbi.nlm.nih.gov/articles/PMC12294548/) | O nosso jogo não vê uma bola física. Ele vê a mão e precisa tratar o movimento da mão como âncora gestual aproximada, não reconstruir a trajetória real da bola. |
| A direção deixa marcas no tronco e no ombro, além do punho. | **Média.** Um estudo de forehand de elite encontrou diferença de rotação do ombro para cruzada versus inside-out em pontos do backswing e do contato. A contribuição mais forte para a velocidade da raquete veio de braço superior e extensão do antebraço; mão/punho contribuíram menos. [Pedro et al., 2022](https://www.mdpi.com/1422-8220/22/3/1283) | Foram 72 golpes de jogadores de elite em ambiente competitivo, com sensores inerciais; isso não prova que uma webcam de frente identifique intenção de direção em qualquer pessoa. Apoia usar contexto corporal como viés e não como árbitro isolado. |
| Pose monocular pode preservar a sequência temporal mesmo com erro de posição. | **Média-alta para a classe de sistema, baixa para MediaPipe neste app.** Uma validação de 2026 de outro sistema monocular de tênis, com nove jogadores, reportou erro médio de posição 3D de 69,5–88,3 mm, mas boa concordância temporal em trajetórias articulares. Oclusão e ambiguidade de profundidade aumentaram erros em fases rápidas. [Zhao et al., 2026](https://www.mdpi.com/1424-8220/26/5/1411) | É outro modelo e outro protocolo. Não valida as coordenadas, o filtro ou os limiares de Nevergear. A consequência útil é preferir eventos relativos e temporais a alegações de anatomia absoluta. |
| A direção por pose pode falhar ao trocar de jogador. | **Média, preliminar.** Um preprint de 2026 treinado em 1.281 sequências de oito jogadores reportou 61,9% para direção em divisão aleatória; no teste em um jogador não visto, a predição de direção caiu para a classe majoritária. [Wang et al., preprint 2026](https://arxiv.org/abs/2606.15992) | Amostra pequena e preprint sem revisão por pares. A divisão aleatória pode compartilhar estilo e pessoa entre treino e teste, então o número agregado não demonstra generalização. |
| A amostragem baixa limita picos de velocidade. | **Alta como limite de medida, média quanto ao tamanho do viés neste detector.** A 30 fps há um quadro a cada 33,3 ms; uma diferença finita mede deslocamento médio do intervalo e não recupera um pico que ocorreu entre quadros. Um estudo de downsampling de forças de aterrissagem encontrou frequências mínimas distintas conforme a variável — 180 Hz para estimar 90% do pico de força na corrida — mostrando que a taxa adequada depende do fenômeno. [Cazzola et al., 2022](https://pubmed.ncbi.nlm.nih.gov/35288314/) | O estudo é sobre força de reação do solo, não velocidade do punho. A taxa de erro do `power01` precisa ser medida com nossos próprios dados; não se deve importar o número de 180 Hz como requisito do jogo. |
| Spin exige estado físico e direção de rotação, não apenas um rótulo. | **Alta para o mecanismo; baixa para inferir spin real pela webcam.** Modelos com arrasto, força de Magnus e impulso angular no quique reproduzem curvas e ressaltos de bolas girando. [Mencke et al., 2020](https://doi.org/10.1119/10.0001659) | A pose não observa a raquete nem a orientação da face no impacto. O sinal atual é só um proxy do movimento vertical do punho, sem calibração para rpm ou coeficientes físicos reais. |

**Nota sobre o número de 43,9% fornecido na solicitação:** não localizei, nas buscas pelo valor e pela descrição, a referência bibliográfica exata do estudo de 2026 em três classes. Trato esse número como evidência fornecida pelo usuário, ainda sem verificação independente. O preprint encontrado acima reforça a cautela com direção, mas não é o mesmo resultado.

## Arquitetura proposta

### 1. Um `SwingMeasurement` por gesto confirmado

Produzir a medida no pipeline de cinemática, junto do detector, a partir dos `PoseSnapshot` já recebidos. Não há motivo demonstrado para alterar worker, protocolo de câmera ou modelo de pose nesta fase.

Campos úteis:

- mão, lado, timestamps de início, pico e confirmação;
- deslocamento lateral e vertical no referencial do tronco, mais duração e intervalo real entre amostras;
- intensidade em uma banda calibrada por pessoa, mantendo o valor contínuo apenas para diagnóstico;
- orientação relativa ombros–quadril no início e no pico, como contexto de direção;
- confiança e cobertura temporal das landmarks usadas;
- qualidade da estimativa, incluindo lacunas longas, oclusão e velocidades derivadas de poucos quadros.

A medida deve ser calculada no referencial do corpo e persistir como fotografia imutável do golpe. Isso evita que a adjudicação posterior dependa das landmarks atuais, já referentes a outro instante. Não transformar valores monoculares em coordenadas métricas absolutas.

### 2. Arbitragem separada por habilidade

- **Contato:** continua sendo decidido pelo `peakTimestampMs` e pelo rewind já existente.
- **Potência:** primeiro manter intensidade em bandas (por exemplo, leve/média/forte) e exigir ordem monotônica entre banda e pace. A força afeta o pace tanto no rally quanto no saque; timing e movimento do jogador continuam limitando risco e qualidade.
- **Direção:** começar validando o blend do protótipo descrito pelo usuário (`aimX = timing × 0,5 + gesto × 0,5`). A trajetória corporal só corrige a mira dentro de um limite; baixa confiança reduz esse peso até zero. Timing ainda escolhe a direção quando os sinais discordam ou a pose está fraca.
- **Spin:** mapear a escovada vertical em poucos níveis assinados e levá-la ao estado da bola. O sinal atual permite, no máximo, topspin/backspin arcade. Para curva lateral de slice, a pose atual não identifica de forma suficiente a orientação da raquete.
- **Saque:** manter a mesma medida do swing, mas adjudicar um perfil de saque próprio: potência em bandas determina pace, timing relativo ao toss modula qualidade/risco e altura/contexto do contato pode modular trajetória. “Saque forte” não deve depender só de cruzar uma janela binária de ±130 ms.

### 3. Toss observado como relógio pessoal

Usar a mão livre para segmentar `preparação → elevação → ápice aparente → swing`, guardando deslocamento relativo ao ombro e duração. Aprender uma linha de base simples por jogador (mediana e dispersão das primeiras tentativas válidas) e adaptar a janela do hit ao ritmo observado. A mão fornece o relógio e a postura do lançamento; não seguir a mão depois da soltura como se fosse a bola.

O teste de elegibilidade deve usar a mão livre, confiança das landmarks e ordem temporal. Se a mão sair do quadro ou tiver uma lacuna, a janela volta ao comportamento arcade amplo; o jogador não deve perder o ponto por baixa confiança de pose.

### 4. Física de spin arcade, mas real no jogo

Adicionar ao `BallState` um spin assinado, com eixo simplificado no plano vertical. Integrar uma força lateral ao sentido de voo (Magnus reduzido e limitado para legibilidade) e atualizar velocidade horizontal/vertical no impacto com a quadra por um impulso tangencial calibrado. Topspin deve mergulhar a trajetória e acelerar/baixar o quique; backspin deve flutuar mais e reduzir ou inverter parte do avanço no quique. Começar sem drag complexo: é suficiente para a agência do jogador e continua determinístico. A faixa de spin é parâmetro de jogo, não uma estimativa física em rotações por minuto.

## Implementação nesta worktree

- `SwingDetector` agora anexa ao golpe confirmado o deslocamento corporal do início da janela até o pico, confiança, quantidade de amostras e duração. O `SportActionEvent` leva essa fotografia até o adjudicador sem alterar o protocolo do worker.
- A direção combina timing e gesto. Com confiança máxima cada sinal pesa 50%; gesto ausente ou insuficiente mantém o caminho antigo por timing. A matriz sintética cobre forehand/backhand e mãos espelhadas; o sinal ainda precisa de validação jogando.
- O pace do rally usa três bandas de intensidade. O saque também usa essas bandas para escolher duração de voo; o timing continua controlando a direção fina, a qualidade e o visual de saque forte.
- `BallState` carrega spin assinado. Topspin e slice mudam a aceleração vertical, o avanço e a altura do quique; o integrador analítico continua determinístico.
- A janela do saque usa o ápice observado do punho da mão livre, interpola o instante entre frames e aprende a duração mediana do toss para fallback na sessão. O proxy observa a mão, não a bola depois de solta; tracking insuficiente conserva o fallback.
- `ActionPipeline.swingDiagnostics` e `Perception.swingDiagnostics` contam confirmações, eventos enviados ao jogo, supressões por refractory/arbitragem, perdas por tracking e janelas abortadas. `TennisGame` correlaciona eventos recebidos por `eventId` com contato, whiff ou a razão por que o evento foi ignorado. A tela opcional `?swingDebug=1` mostra ambos os lados e exporta contadores, resultados e até os últimos 100 registros como JSON. O diagnóstico reseta ao começar uma partida e não inclui vídeo nem landmarks brutos.

Verificação: `npm test` — 1.307 aprovados e 8 ignorados; `npm run build` concluído; `npm run lint` sem erros. O lint mantém 16 avisos de estilo em `src/site.css`. O playtest ainda precisa confirmar a sensação e o sinal da direção gestual.

## Próxima validação

1. **Direção gestual:** testar o sinal em jogo com timing controlado: mesma janela e varreduras de forehand cruzada e inside-out. Recuar para timing puro quando confiança ou cobertura forem insuficientes. Esse continua sendo o maior risco de sensação invertida.
2. **Força no saque:** manter o timing e variar a intensidade; confirmar que o pace cresce em ordem entre bandas e que timing ruim ainda reduz qualidade.
3. **Spin:** comparar a curva e o quique de dois sinais opostos no mesmo ponto e pace, confirmando que são distinguíveis e legíveis.
4. **Toss individual:** comparar toss lento, rápido, alto e baixo dentro da mesma sessão; tracking fraco deve preservar o fallback, sem produzir falta.
5. **Recall do detector:** swings que nunca passam da confirmação ainda não têm um registro individual. Comparar os movimentos que o jogador diz ter tentado com candidatos confirmados para localizar se a perda vem de cobertura, limiar de deslocamento ou janela temporal.

Para validar em câmera real, abrir o jogo com `?swingDebug=1`, escolher tênis, ativar a câmera e baixar o relatório no painel inferior esquerdo. Os `eventId`s ligam a decisão do detector ao resultado no jogo. `directionConfidence` é uma pontuação derivada de `visibility` e `presence` dos landmarks no MediaPipe; não é uma probabilidade calibrada de direção correta nem uma estimativa de erro físico. As definições de saída do Pose Landmarker estão na [documentação oficial do MediaPipe](https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker?hl=en).

### Experimento mínimo para cada etapa

Reusar gravações de pose e adicionar sessões curtas ao vivo, sem enviar vídeo para servidor. Separar as perguntas para não confundir falha de captura com regra do jogo:

| Pergunta | Comparação | Métrica |
|---|---|---|
| O gesto muda a direção na intenção correta? | Timing puro vs. timing + gesto, com instrução de alvo pré-definida e timing equivalente. | Matriz de confusão balanceada; mudança de acerto contra o acaso de 33,3%; taxa de overrides errados. |
| A intensidade é estável o bastante para agência? | Repetir gestos leves, médios e fortes; capturar na maior taxa estável disponível e comparar essa sequência com versões reduzidas para 30/15 fps. Só comparar com 60 fps quando a câmera realmente capturar nessa taxa; não interpolar quadros. | Ordenação das bandas, repetibilidade dentro da pessoa, pico/latência e golpes perdidos por faixa de confiança. |
| O saque lê potência real do gesto? | Manter timing relativo ao toss e variar só a intensidade. | Pace do saque, taxa de bola dentro, monotonicidade entre bandas e feedback percebido. |
| O spin é visível e jogável? | Mesmo ponto e pace com brush-up e brush-down. | Diferença de ápice, posição/altura após bounce, rebotes e preferência do jogador. |
| O toss individual melhora a janela? | Janela fixa vs. janela personalizada com tosses de ritmos diferentes. | Erro de contato relativo ao ápice estimado, swings aceitos/rejeitados e faltas indevidas. |
| Onde o adjudicador perde gestos? | Medida de todos os candidatos versus eventos consumidos pelo jogo. | Recall do swing, falsos positivos e contagem de candidatos descartados por motivo. |

As gravações e divisões devem ser por sessão e por pessoa. Para o primeiro teste, os pares de gesto com timing equivalente avaliam a sensação individual; alegações de reconhecimento que generalize exigem jogadores e sessões não vistos no ajuste. Os limites de sucesso devem ser definidos antes de ler os resultados. Não usar apenas acurácia global com classes desbalanceadas.

## Limites das alegações

- `power01` é uma entrada relativa de controle. Não é potência mecânica, velocidade de raquete ou força de impacto.
- O resultado de pose de um modelo monocular não equivale a uma reconstrução 3D calibrada. Preferir relações temporais entre landmarks e confiança à leitura de profundidades absolutas.
- O vetor do punho pode sugerir direção, mas timing deve permanecer dominante quando há desacordo ou sinal fraco.
- Sem ver a raquete, o jogo não observa diretamente o ângulo da face, o ponto de contato ou as rotações completas da bola. A física de spin é uma interpretação arcade calibrada por sensação.
- Referências de captura laboratorial (120–250 Hz e múltiplas câmeras) fundamentam fenômenos biomecânicos, não são metas de FPS para o navegador nem garantia de validade para este detector.

## Fontes primárias consultadas

1. Newton, O. et al. (2025). “The Hidden Link in the Kinematic Chain: The Influence of the Tossing arm on Head and Serve Kinematics in Tennis.” *European Journal of Sport Science*. [Texto integral / PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC12294548/). DOI: 10.1002/ejsc.70022.
2. Pedro, B. et al. (2022). “Evaluation of Upper Limb Joint Contribution to Racket Head Speed in Elite Tennis Players Using IMU Sensors: Comparison between the Cross-Court and Inside-Out Attacking Forehand Drive.” *Sensors*, 22(3), 1283. [Texto integral](https://www.mdpi.com/1424-8220/22/3/1283). DOI: 10.3390/s22031283.
3. Zhao, Y. et al. (2026). “Validation of the Transformer-Based Monocular System (Capture4D): A Real-Time Kinematic Analysis in Coaching/Teaching Tennis.” *Sensors*, 26(5), 1411. [Texto integral](https://www.mdpi.com/1424-8220/26/5/1411). DOI: 10.3390/s26051411.
4. Wang, G. et al. (2026). “Multi-Task Tennis Stroke Biomechanics Analysis Using MediaPipe Pose.” [Preprint arXiv:2606.15992](https://arxiv.org/abs/2606.15992).
5. Cazzola, D. et al. (2022). “The impact of sampling frequency on ground reaction force variables.” *Journal of Biomechanics*. [PubMed](https://pubmed.ncbi.nlm.nih.gov/35288314/).
6. Mencke, J. E. et al. (2020). “Flight and bounce of spinning sports balls.” *American Journal of Physics*, 88(11), 934–947. [DOI](https://doi.org/10.1119/10.0001659).
7. Wang, G. et al. (2026). “Monocular 3D Tennis Serve Analysis and Rule-Based Feedback: System Design and Quasi-Experimental Validation.” *Applied Sciences*, 16(13), 6485. [Texto integral](https://www.mdpi.com/2076-3417/16/13/6485). Usado aqui apenas para limites declarados do uso de MediaPipe monocular; o estudo não valida a precisão algorítmica contra captura de referência.
8. Google AI Edge. “Pose Landmarker.” [Documentação oficial](https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker?hl=en). Define `visibility` e `presence` como saídas de landmark em `[0, 1]`; esses campos não são uma probabilidade calibrada de que uma inferência gestual esteja correta.
