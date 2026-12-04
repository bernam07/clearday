# Plano — calendário e férias

Calendário pessoal em português, instalável como PWA e utilizável offline depois da primeira visita. Os dados ficam guardados localmente no browser.

## Executar

Na pasta do projeto, inicia um servidor local:

```bash
python3 -m http.server 8000
```

Abre [http://localhost:8000](http://localhost:8000). O service worker e a instalação PWA não funcionam ao abrir o HTML diretamente como ficheiro; precisam de `localhost` ou de um site servido por HTTPS. Em iPhone/iPad, abre o site no Safari e escolhe **Partilhar → Adicionar ao ecrã principal**.

## Calendário

- Usa as setas para navegar mês a mês e seleciona um dia para ver a agenda.
- Cria eventos com hora de início e duração (10/30 minutos, 1–8 horas ou duração personalizada), ou marca **Dia inteiro**.
- Cria, renomeia, recolore, reordena e oculta categorias. As categorias base são Feriados (laranja), Personal (verde), Trabalho (azul escuro), Férias e Office closure.
- Os feriados nacionais portugueses são gerados para cada ano. Feriados municipais e o Carnaval não estão incluídos.

## Planeador de férias

A aba **Planeador de férias** mantém o planeamento para 2027, com saldo inicial de 22 dias de férias e 5 dias de office closure (ambos editáveis). Marca os dias pretendidos e seleciona **Aprovar** quando cada dia for aprovado: esse dia passa automaticamente para o calendário principal como evento de dia inteiro da categoria **Férias**. Retirar a aprovação ou remover o dia do planeamento também remove o evento sincronizado.

O planeador mantém os dados antigos guardados na versão anterior da app e migra-os automaticamente na primeira abertura da versão nova.
